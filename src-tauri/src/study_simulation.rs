//! Read-only FSRS scenarios. One request runs a single seeded trajectory.
use super::*;
use fsrs::{FSRS, MemoryState};

#[derive(Clone)]
struct Card {
    state: Option<MemoryState>,
    due: i64,
    last: i64,
}

pub fn run(c: &Connection, p: &Value) -> Result<Value> {
    const DAY: i64 = 86_400_000;
    let now = p["now"]
        .as_i64()
        .filter(|n| *n > 0 && *n < 4_000_000_000_000)
        .context("Data inválida.")?;
    let target = p["target"].as_u64().unwrap_or(90).clamp(75, 98) as f32 / 100.;
    let limit = p["limit"].as_u64().unwrap_or(0).min(9999) as usize;
    let daily = p["daily"].as_u64().unwrap_or(10).min(9999) as usize;
    let maximum = p["maximum"].as_i64().unwrap_or(36500).clamp(1, 36500);
    let retry = p["retry"].as_i64().unwrap_or(1).clamp(1, 1440) * 60000;
    let mut seed = p["seed"].as_u64().unwrap_or(23);
    let mut sample = || {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
        (seed >> 40) as f32 / 16777216.
    };
    let mut cards = Vec::new();
    let mut fresh: Vec<i64> = Vec::new();
    // Retrospective check on a fixed cohort. Hide every event at or after the cutoff.
    let history = p["history"] == true;
    let historical="WITH prior AS (
        SELECT r.*,row_number() OVER(PARTITION BY r.card ORDER BY r.stamp DESC,r.id DESC) rn
        FROM reviews r WHERE r.stamp<?2)
        SELECT c.id,1,r.stability,r.difficulty,r.fast,r.stamp,r.due FROM cards c
        JOIN prior r ON c.id=r.card AND r.rn=1 WHERE c.deck=?1 AND r.due>r.stamp AND r.stability>0 ORDER BY c.id";
    let current="SELECT c.id,c.reps,c.stability,c.difficulty,c.fast,c.last_review,max(c.due,coalesce(s.deferred,0)) FROM cards c LEFT JOIN card_study s ON s.card=c.id
        WHERE c.deck=? AND c.id NOT IN(SELECT card FROM card_trash) AND NOT EXISTS(SELECT 1 FROM settings WHERE key='suspended:'||c.id) ORDER BY c.id";
    let mut q = c.prepare(if history { historical } else { current })?;
    let deck = required(p, "deck")?;
    let mut rows = if history {
        q.query(params![deck, now])?
    } else {
        q.query([deck])?
    };
    let ids: std::collections::HashSet<&str> = p["ids"]
        .as_array()
        .context("Seleção ausente.")?
        .iter()
        .filter_map(Value::as_str)
        .collect();
    while let Some(r) = rows.next()? {
        if !ids.contains(r.get_ref(0)?.as_str()?) {
            continue;
        }
        let due = r.get(6)?;
        if r.get::<_, i64>(1)? == 0 {
            fresh.push(due);
            continue;
        }
        let s: Option<f32> = r.get(2)?;
        if let Some(s) = s.filter(|s| *s > 0.) {
            cards.push(Card {
                state: Some(study_actions::memory(
                    s,
                    r.get(3)?,
                    r.get::<_, Option<f32>>(4)?.unwrap_or(0.),
                )),
                due,
                last: r.get(5)?,
            });
        }
    }
    fresh.sort_unstable_by(|a, b| b.cmp(a));
    let fs = FSRS::default();
    let mut days = Vec::new();
    for i in 0..30 {
        let at = now + i * DAY;
        let mut due = cards
            .iter()
            .enumerate()
            .filter(|(_, c)| c.due < at + DAY)
            .map(|(i, c)| (c.due, i))
            .collect::<Vec<_>>();
        due.sort_unstable();
        let remaining = if limit > 0 {
            due.len().saturating_sub(limit)
        } else {
            0
        };
        due.truncate(due.len() - remaining);
        let reviews = due.len();
        let mut introduced = 0;
        while introduced < daily && fresh.last().is_some_and(|t| *t <= at) {
            introduced += 1;
            fresh.pop();
        }
        for _ in 0..introduced {
            due.push((at, cards.len()));
            cards.push(Card {
                state: None,
                due: at,
                last: at,
            });
        }
        let (mut lapses, mut retries) = (0, 0);
        for (_, j) in due {
            let card = &mut cards[j];
            let review_at = at.max(card.due);
            let elapsed = (review_at - card.last).max(0) as f32 / DAY as f32;
            let prob = card
                .state
                .map(|m| fs.current_retrievability(m, elapsed))
                .unwrap_or(1.);
            let next = fs.next_states_with_elapsed_days(card.state, target, elapsed)?;
            let mut when = review_at;
            let result = if sample() >= prob {
                lapses += 1;
                if review_at + retry >= at + DAY {
                    card.state = Some(next.again.memory);
                    card.last = review_at;
                    card.due = review_at + retry;
                    continue;
                }
                retries += 1;
                when += retry;
                fs.next_states_with_elapsed_days(
                    Some(next.again.memory),
                    target,
                    retry as f32 / DAY as f32,
                )?
                .good
            } else {
                next.good
            };
            card.state = Some(result.memory);
            card.last = when;
            card.due = when + (result.interval.round() as i64).clamp(1, maximum) * DAY;
        }
        let remembered: f32 = cards
            .iter()
            .filter_map(|c| {
                c.state.map(|m| {
                    fs.current_retrievability(m, ((at + DAY - c.last).max(0) as f32) / DAY as f32)
                })
            })
            .sum();
        days.push(json!({"introduced":introduced,"reviews":reviews,"lapses":lapses,"retries":retries,"backlog":remaining,"remembered":remembered.round()}));
    }
    Ok(Value::Array(days))
}
