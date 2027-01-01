//! RWKV-Instant decides eligibility only. FSRS-7 owns memory and the fallback dates.
//! Source and model pins, validation and attribution are documented in docs/fushi.md.
use anyhow::{Result, ensure};
use fushi_rwkv::{Model, ReviewInput, RwkvRuntime, SMALL_MODEL_INT8_SHA256};
use rusqlite::Connection;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, path::Path, sync::Mutex};

const MODEL_FILE: &str = "sm113_weights.int8.bin";
const DAY: i64 = 86_400_000;
static CACHE: Mutex<Option<Engine>> = Mutex::new(None);

#[derive(Debug, PartialEq, Clone)]
struct Answer {
    card: String,
    deck: String,
    at: i64,
    grade: u8,
    duration: i64,
}

fn key(s: &str) -> i64 {
    let hash = Sha256::digest(s.as_bytes());
    // Leave headroom for the offset added internally to card IDs by fushi_rwkv.
    i64::from_le_bytes(hash[..8].try_into().unwrap()) & (i64::MAX >> 1)
}

fn day(ms: i64, zone: i64) -> i64 {
    (ms + zone).div_euclid(DAY)
}

// First encounter, initial learning, regular review, relearning, same-day repeat.
fn state(last: Option<(u8, bool, i64)>, today: i64) -> i64 {
    match last {
        None => 0,
        Some((1, false, _)) => 1,
        Some((1, true, _)) => 3,
        Some((_, _, d)) if d == today => 4,
        _ => 2,
    }
}

fn input(a: &Answer, at: i64, previous: Option<i64>, zone: i64, kind: Option<i64>) -> ReviewInput {
    let id = key(&a.card);
    ReviewInput {
        card_id: id,
        note_id: Some(id),
        deck_id: Some(key(&a.deck)),
        preset_id: Some(1),
        is_query: kind.is_none(),
        ease: kind.map(|_| a.grade),
        duration_millis: kind.map(|_| a.duration),
        card_type: kind,
        day_offset: Some(day(at, zone)),
        current_elapsed_days: Some(previous.map_or(-1, |p| day(at, zone) - day(p, zone))),
        current_elapsed_seconds: Some(previous.map_or(-1, |p| at / 1000 - p / 1000)),
    }
}

struct Engine {
    runtime: RwkvRuntime,
    model_path: std::path::PathBuf,
    zone: i64,
    history: Vec<Answer>,
    // Last answer index and whether this card has ever graduated.
    last: BTreeMap<String, (usize, bool)>,
    cached: Option<(i64, Value)>,
}

impl Engine {
    fn new(zone: i64, path: &Path) -> Result<Self> {
        ensure!(
            std::fs::metadata(path)?.len() == 436391,
            "Modelo incompleto"
        );
        let weights = std::fs::read(path)?;
        ensure!(
            format!("{:x}", Sha256::digest(&weights)) == SMALL_MODEL_INT8_SHA256,
            "Pesos inválidos"
        );
        let model = Model::from_bytes(&weights)?;
        Ok(Self {
            runtime: RwkvRuntime::new(&model, model.kind().default_precision(), 2)?,
            model_path: path.to_owned(),
            zone,
            history: Vec::new(),
            last: BTreeMap::new(),
            cached: None,
        })
    }

    fn score(&mut self, events: Vec<Answer>, now: i64, target: Option<&str>) -> Result<Value> {
        if events.len() != self.history.len() {
            self.cached = None;
            let mut inputs = Vec::new();
            for (i, a) in events.iter().enumerate().skip(self.history.len()) {
                let last = self
                    .last
                    .get(&a.card)
                    .map(|&(j, learned)| (&events[j], learned));
                let kind = state(
                    last.map(|(p, learned)| (p.grade, learned, day(p.at, self.zone))),
                    day(a.at, self.zone),
                );
                inputs.push(input(
                    a,
                    a.at,
                    last.map(|(p, _)| p.at),
                    self.zone,
                    Some(kind),
                ));
                self.last.insert(
                    a.card.clone(),
                    (i, a.grade != 1 || last.is_some_and(|(_, b)| b)),
                );
            }
            self.runtime.replay(&inputs, false)?;
            self.history = events;
        }
        if let Some(card)=target {
            let Some(&(i,_))=self.last.get(card) else {return Ok(Value::Null)};
            let a=&self.history[i];
            let p=self.runtime.query(&[input(a,now,Some(a.at),self.zone,None)])?;
            return Ok(json!(p.first().copied().filter(|v|(0.0..=1.0).contains(v))));
        }
        let minute = now / 60_000;
        if let Some((m, v)) = &self.cached {
            if minute == *m {
                return Ok(v.clone());
            }
        }
        let today = day(now, self.zone);
        let end = (today + 1) * DAY - self.zone - 1;
        let mut ids = Vec::new();
        let mut queries = Vec::new();
        for &(i, _) in self.last.values() {
            let a = &self.history[i];
            // Again follows the explicit one-minute step, even across midnight.
            if a.grade == 1 {
                continue;
            }
            let at = if day(a.at, self.zone) == today {
                now
            } else {
                end
            };
            queries.push(input(a, at, Some(a.at), self.zone, None));
            ids.push(&a.card);
        }
        let scores = if queries.is_empty() {
            vec![]
        } else {
            self.runtime.query(&queries)?
        };
        ensure!(
            scores.len() == ids.len() && scores.iter().all(|r| (0.0..=1.0).contains(r)),
            "Previsão indisponível"
        );
        let result =
            json!({"scores":ids.into_iter().zip(scores).collect::<BTreeMap<_,_>>(),"asOf":now});
        self.cached = Some((minute, result.clone()));
        Ok(result)
    }
}

fn evaluate_for(cache: &mut Option<Engine>, c: &Connection, now: i64, zone: i64,target:Option<&str>) -> Result<Value> {
    let mut q = c.prepare("SELECT r.card,c.deck,r.stamp,r.grade,r.duration FROM reviews r JOIN cards c ON c.id=r.card WHERE r.card NOT IN (SELECT card FROM card_trash) ORDER BY r.stamp,r.id")?;
    let events = q
        .query_map([], |r| {
            Ok(Answer {
                card: r.get(0)?,
                deck: r.get(1)?,
                at: r.get(2)?,
                grade: r.get(3)?,
                duration: r.get(4)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    ensure!(
        events.iter().all(|a| (0..=now).contains(&a.at)),
        "Confira a data e a hora do dispositivo"
    );
    let path = Path::new(c.path().unwrap_or_default())
        .parent()
        .map(|p| p.join("srs").join(MODEL_FILE));
    // A sandboxed test profile may deliberately remove the model to exercise FSRS fallback.
    #[cfg(not(test))]
    let path = super::accelerator::engines()
        .ok()
        .map(|e| e.join("Core").join(MODEL_FILE))
        .filter(|p| p.is_file())
        .or(path);
    #[cfg(test)]
    let path = path.or_else(|| {
        Some(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../.tools/rwkv-model")
                .join(MODEL_FILE),
        )
    });
    let path = path.ok_or_else(|| anyhow::anyhow!("Perfil indisponível"))?;
    // Rebuild on a profile change, retroactive import, deck change, deletion or time zone change.
    if cache
        .as_ref()
        .is_none_or(|s| s.model_path != path || s.zone != zone || !events.starts_with(&s.history))
    {
        *cache = Some(Engine::new(zone, &path)?);
    }
    cache.as_mut().unwrap().score(events, now,target)
}

fn evaluate(cache:&mut Option<Engine>,c:&Connection,now:i64,zone:i64)->Result<Value>{
    evaluate_for(cache,c,now,zone,None)
}
pub fn forecast(c:&Connection,id:&str,now:i64)->Value{
    let mut cache=CACHE.lock().unwrap_or_else(|p|p.into_inner());
    let zone=i64::from(chrono::Local::now().offset().local_minus_utc())*1000;
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(||evaluate_for(&mut cache,c,now,zone,Some(id)))){
        Ok(Ok(v))=>v,
        _=>{*cache=None;Value::Null}
    }
}
pub fn queue(c: &Connection) -> Value {
    let zone = i64::from(chrono::Local::now().offset().local_minus_utc()) * 1000;
    let mut cache = CACHE.lock().unwrap_or_else(|p| p.into_inner());
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        evaluate(&mut cache, c, super::stamp(), zone)
    })) {
        Ok(Ok(v)) => v,
        _ => {
            *cache = None;
            Value::Null
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn replay_after_late_import_matches_clean_runtime() -> Result<()> {
        let c = Connection::open_in_memory()?;
        c.execute_batch(
            "CREATE TABLE card_trash(card);CREATE TABLE cards(id,deck);CREATE TABLE reviews(id,card,stamp,grade,duration);
        INSERT INTO cards VALUES('c','default'),('b','default');
        INSERT INTO reviews VALUES(1,'c',110000000,3,2400),(2,'b',120000000,1,4500);",
        )?;
        let mut cache = None;
        let now = DAY * 4 + 60000;
        let first = evaluate(&mut cache, &c, now, 0)?;
        assert!(first["scores"]["c"].is_number());
        assert!(first["scores"]["b"].is_null());
        c.execute("INSERT INTO reviews VALUES(3,'b',130000000,3,1200)", [])?;
        let next = evaluate(&mut cache, &c, now, 0)?;
        assert_eq!(next, evaluate(&mut None, &c, now, 0)?);
        c.execute("INSERT INTO reviews VALUES(4,'c',98000000,1,2600)", [])?;
        let late = evaluate(&mut cache, &c, now, 0)?;
        assert_eq!(late, evaluate(&mut None, &c, now, 0)?);
        assert_ne!(next["scores"]["c"], late["scores"]["c"]);
        assert_eq!(late, evaluate(&mut cache, &c, now, 0)?);
        assert!(evaluate(&mut cache, &c, 10000, 0).is_err());
        Ok(())
    }
    #[test]
    fn rejects_missing_and_damaged_weights() -> Result<()> {
        let file = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        assert!(Engine::new(0, &file).is_err());
        std::fs::write(&file, vec![0u8; 436391])?;
        let result = Engine::new(0, &file);
        std::fs::remove_file(file)?;
        assert!(result.is_err());
        Ok(())
    }
    #[test]
    fn scheduling_day_and_state_follow_local_midnight() {
        let zone = -3 * 3600_000;
        assert_eq!(day(DAY + 10799999, zone), 0);
        assert_eq!(day(DAY + 10800000, zone), 1);
        assert_eq!(state(None, 1), 0);
        assert_eq!(state(Some((1, false, 1)), 1), 1);
        assert_eq!(state(Some((1, true, 1)), 1), 3);
        assert_eq!(state(Some((3, true, 1)), 1), 4);
        assert_eq!(state(Some((3, true, 1)), 2), 2);
    }
}
