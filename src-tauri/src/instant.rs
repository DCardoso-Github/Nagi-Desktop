//! RWKV-Instant decides eligibility only. FSRS-7 owns memory and the fallback dates.
//! Source and model pins, validation and attribution are documented in docs/fushi.md.
mod checkpoint;
use anyhow::{Result, ensure};
use fushi_rwkv::{Model, ReviewInput, RwkvRuntime, SMALL_MODEL_INT8_SHA256};
use rusqlite::Connection;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, path::Path, sync::Mutex};

const MODEL_FILE: &str = "sm113_weights.int8.bin";
const DAY: i64 = 86_400_000;
// sm113 already processes 4,096 answers per call internally. Bound the
// temporary inputs *before* replay() copies them. Keep the stream chronological
// across blocks, including the deck, preset and user states shared by cards.
const REPLAY_BATCH: usize = 4096;
const QUERY_BATCH: usize = REPLAY_BATCH * 2;

fn worker_count(answers: usize, available: usize) -> usize {
    if answers < REPLAY_BATCH || available < 4 {
        return available.clamp(1, 2);
    }
    // The network parallelizes independent operations within each layer.
    // Leave room for the UI and bound synchronization overhead on large CPUs.
    (available - 1).min(4)
}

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
    checkpoint: Option<std::path::PathBuf>,
    checkpoint_at: usize,
    zone: i64,
    history: Vec<Answer>,
    // Last answer index and whether this card has ever graduated.
    last: BTreeMap<String, (usize, bool)>,
    cached: Option<(i64, Value)>,
}

impl Engine {
    fn new(zone: i64, path: &Path, workers: usize) -> Result<Self> {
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
            runtime: RwkvRuntime::new(&model, model.kind().default_precision(), workers)?,
            model_path: path.to_owned(),
            checkpoint: None,
            checkpoint_at: 0,
            zone,
            history: Vec::new(),
            last: BTreeMap::new(),
            cached: None,
        })
    }

    fn score(&mut self, events: Vec<Answer>, now: i64, target: Option<&str>) -> Result<Value> {
        self.score_in_blocks::<REPLAY_BATCH, QUERY_BATCH>(events, now, target)
    }

    fn score_in_blocks<const REPLAY: usize, const QUERY: usize>(
        &mut self,
        events: Vec<Answer>,
        now: i64,
        target: Option<&str>,
    ) -> Result<Value> {
        if events.len() != self.history.len() {
            self.cached = None;
            // Rebuild the inexpensive per-card index even when a snapshot was restored.
            // A missing, obsolete or damaged checkpoint simply falls back to full replay.
            if self.history.is_empty() {
                if let Some(file) = &self.checkpoint {
                    self.checkpoint_at = checkpoint::restore(&mut self.runtime, file, &events, self.zone).unwrap_or(0);
                }
            }
            let unseen = events.len() - self.history.len().max(self.checkpoint_at);
            let mut inputs = Vec::with_capacity(unseen.min(REPLAY));
            for (i, a) in events.iter().enumerate().skip(self.history.len()) {
                let last = self
                    .last
                    .get(&a.card)
                    .map(|&(j, learned)| (&events[j], learned));
                if i >= self.checkpoint_at {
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
                    if inputs.len() == REPLAY {
                        self.runtime.replay(&inputs, false)?;
                        inputs.clear();
                    }
                }
                self.last.insert(
                    a.card.clone(),
                    (i, a.grade != 1 || last.is_some_and(|(_, b)| b)),
                );
            }
            if !inputs.is_empty() {
                self.runtime.replay(&inputs, false)?;
            }
            self.history = events;
        }
        if let Some(card)=target {
            let Some(&(i,_))=self.last.get(card) else {return Ok(Value::Null)};
            let a=&self.history[i];
            let p=self.runtime.query(&[input(a,now,Some(a.at),self.zone,None)])?;
            return Ok(json!(p.first().copied().filter(|v|(0.0..=1.0).contains(v))));
        }
        // Never block a grade to persist a cache. Rate-limit retries on a read-only disk.
        if self.history.len() - self.checkpoint_at >= checkpoint::STRIDE {
            if let Some(file) = &self.checkpoint {
                let _ = checkpoint::save(&self.runtime, file, &self.history, self.zone);
                self.checkpoint_at = self.history.len();
            }
        }
        let minute = now / 60_000;
        if let Some((m, v)) = &self.cached {
            if minute == *m {
                return Ok(v.clone());
            }
        }
        let today = day(now, self.zone);
        let end = (today + 1) * DAY - self.zone - 1;
        let mut scores = serde_json::Map::new();
        let mut queries = Vec::with_capacity(self.last.len().min(QUERY));
        let mut ids = Vec::with_capacity(queries.capacity());
        let mut flush = |ids: &mut Vec<&String>, queries: &mut Vec<ReviewInput>| -> Result<()> {
            let values = self.runtime.query(queries)?;
            ensure!(
                values.len() == ids.len() && values.iter().all(|r| (0.0..=1.0).contains(r)),
                "Previsão indisponível"
            );
            scores.extend(ids.drain(..).cloned().zip(values.into_iter().map(Value::from)));
            queries.clear();
            Ok(())
        };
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
            if queries.len() == QUERY {
                flush(&mut ids, &mut queries)?;
            }
        }
        if !queries.is_empty() {
            flush(&mut ids, &mut queries)?;
        }
        let mut result = json!({"asOf":now});
        result["scores"] = Value::Object(scores);
        self.cached = Some((minute, result.clone()));
        Ok(result)
    }
}

fn evaluate_for(
    cache: &mut Option<Engine>,
    c: &Connection,
    now: i64,
    zone: i64,
    target: Option<&str>,
) -> Result<Value> {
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
    let checkpoint = c
        .path()
        .map(Path::new)
        .filter(|p| p.is_absolute() && p.ends_with("study.sqlite"))
        .map(|p| p.with_file_name("instant-cache-v1.bin"));
    // In FSRS-only installations, skip reading the entire history for an unavailable model.
    ensure!(path.is_file(), "Modelo indisponível");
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
    // Rebuild on a profile change, retroactive import, deck change, deletion or time zone change.
    if cache.as_ref().is_none_or(|s| {
        s.model_path != path
            || s.checkpoint != checkpoint
            || s.zone != zone
            || !events.starts_with(&s.history)
    }) {
        let available = std::thread::available_parallelism().map_or(2, |n| n.get());
        let mut engine = Engine::new(zone, &path, worker_count(events.len(), available))?;
        engine.checkpoint = checkpoint;
        *cache = Some(engine);
    }
    cache.as_mut().unwrap().score(events, now, target)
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
    fn checkpoint_matches_replay_and_rejects_stale_inputs() -> Result<()> {
        let file = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let weights = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../.tools/rwkv-model")
            .join(MODEL_FILE);
        let events: Vec<Answer> = (1..=6)
            .map(|i| Answer {
                card: if i % 2 == 0 { "a".into() } else { "b".into() },
                deck: "空".into(),
                at: i * DAY,
                grade: if i == 1 { 1 } else { 3 },
                duration: 2500,
            })
            .collect();
        let now = 8 * DAY;
        let mut seed = Engine::new(0, &weights, 2)?;
        let before = seed.score(events[..4].to_vec(), now, None)?;
        checkpoint::save(&seed.runtime, &file, &seed.history, 0)?;
        let run = |input: &[Answer], zone: i64, expected: usize| -> Result<Value> {
            let mut restored = Engine::new(zone, &weights, 2)?;
            restored.checkpoint = Some(file.clone());
            let actual = restored.score(input.to_vec(), now, None)?;
            assert_eq!(restored.checkpoint_at, expected);
            let mut fresh = Engine::new(zone, &weights, 2)?;
            assert_eq!(actual, fresh.score(input.to_vec(), now, None)?);
            assert_eq!(
                restored.score(input.to_vec(), now + 60000, Some("a"))?,
                fresh.score(input.to_vec(), now + 60000, Some("a"))?
            );
            Ok(actual)
        };
        assert_eq!(before, run(&events[..4], 0, 4)?);
        run(&events, 0, 4)?;
        run(&events[..3], 0, 0)?;
        run(&events, 3600000, 0)?;
        for field in 0..5 {
            let mut changed = events.clone();
            match field {
                0 => changed[1].grade = 1,
                1 => changed[1].duration += 1,
                2 => changed[1].deck.push('a'),
                3 => changed[1].card.push('b'),
                _ => changed[1].at += 1,
            }
            run(&changed, 0, 0)?;
        }
        let mut bytes = std::fs::read(&file)?;
        // The streamed payload must still be the exact native snapshot.
        assert_eq!(&bytes[40..], seed.runtime.snapshot()?.as_slice());
        *bytes.last_mut().unwrap() ^= 1;
        std::fs::write(&file, &bytes)?;
        run(&events, 0, 0)?;
        std::fs::write(&file, &bytes[..24])?;
        run(&events, 0, 0)?;
        std::fs::remove_file(file)?;
        Ok(())
    }

    #[test]
    fn worker_budget_bounds_parallel_replay() {
        assert_eq!(worker_count(0, 16), 2);
        assert_eq!(worker_count(100_000, 1), 1);
        assert_eq!(worker_count(100_000, 2), 2);
        assert_eq!(worker_count(100_000, 4), 3);
        assert_eq!(worker_count(100_000, 64), 4);
    }

    #[test]
    fn parallel_blocks_match_single_replay_and_future_answers() -> Result<()> {
        let weights = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../.tools/rwkv-model")
            .join(MODEL_FILE);
        let zone = -3 * 3_600_000;
        // Tied timestamps, cards recurring across local midnight, mixed decks,
        // and an incomplete block both before and after an appended answer.
        let events: Vec<_> = (0..155)
            .map(|i| Answer {
                card: format!("c{}", i % 41),
                deck: format!("日本語::{}", i % 41 % 3),
                at: DAY - zone - 1_000 + (i / 2) * 1_000,
                grade: (1 + i % 4) as u8,
                duration: 550 + i * 5,
            })
            .collect();
        let now = DAY - zone + 80_000;
        let mut serial = Engine::new(zone, &weights, 2)?;
        let mut parallel = Engine::new(zone, &weights, 4)?;
        for n in [138, 154, 155] {
            let one = serial.score_in_blocks::<512, 512>(events[..n].to_vec(), now, None)?;
            let split = parallel.score_in_blocks::<17, 11>(events[..n].to_vec(), now, None)?;
            assert_eq!(one, split);
            assert_eq!(serial.last, parallel.last);
            assert!(serial.runtime.snapshot()? == parallel.runtime.snapshot()?);
            for a in &events[n - 41..n] {
                assert_eq!(split["scores"][&a.card].is_null(), a.grade == 1);
            }
            assert_eq!(
                serial.score(events[..n].to_vec(), now + 1000, Some("c0"))?,
                parallel.score(events[..n].to_vec(), now + 1000, Some("c0"))?
            );
        }
        Ok(())
    }

    #[test]
    fn rejects_missing_and_damaged_weights() -> Result<()> {
        let file = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        assert!(Engine::new(0, &file, 2).is_err());
        std::fs::write(&file, vec![0u8; 436391])?;
        let result = Engine::new(0, &file, 2);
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
