//! Supplementary labels only. Never add estimates to the fixed study syllabus.
use super::*;
use std::{collections::HashMap, sync::OnceLock};

#[derive(Default)]
struct Index {
    words: HashMap<(String, String), u8>,
    spelling: HashMap<String, u8>,
    grammar: HashMap<String, u8>,
    kanji: HashMap<char, u8>,
}
fn normalize(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| match c {
            'ァ'..='ヶ' => char::from_u32(c as u32 - 96).unwrap_or(c),
            '剥' => '剝',
            '叱' => '𠮟',
            '填' => '塡',
            '頬' => '頰',
            _ => c,
        })
        .collect()
}
fn reference() -> &'static Index {
    static INDEX: OnceLock<Index> = OnceLock::new();
    INDEX.get_or_init(|| {
        let data: Value = serde_json::from_str(include_str!("../../src/study-reference.txt"))
            .expect("study reference");
        let mut idx = Index::default();
        for section in ["words", "kanji", "grammar"] {
            for row in data[section].as_array().unwrap() {
                let Some(level) = row[0]
                    .as_str()
                    .and_then(|s| s.strip_prefix('N'))
                    .and_then(|s| s.parse::<u8>().ok())
                    .filter(|v| (1..=5).contains(v))
                else {
                    continue;
                };
                let word = normalize(row[1].as_str().unwrap_or(""));
                match section {
                    "words" => {
                        let reading = normalize(row[2].as_str().unwrap_or(""));
                        idx.spelling
                            .entry(word.clone())
                            .and_modify(|v| {
                                if *v != level {
                                    *v = 0
                                }
                            })
                            .or_insert(level);
                        idx.words.insert((word, reading), level);
                    }
                    "grammar" => {
                        idx.grammar
                            .entry(word.trim_start_matches(['～', '〜', '~']).to_owned())
                            .or_insert(level);
                    }
                    _ => {
                        if let Some(k) = word.chars().next() {
                            idx.kanji.insert(k, level);
                        }
                    }
                }
            }
        }
        idx
    })
}

fn estimate(
    db: &Connection,
    raw: &str,
    reading: &str,
    word: &str,
    index: &Index,
    has_meta: bool,
) -> Result<Option<u8>> {
    if word.chars().count() > 18 || word.contains(['。', '？', '！', '、']) {
        return Ok(None);
    }
    let mut hardest = None;
    for ch in word
        .chars()
        .filter(|c| matches!(c,'一'..='龯'|'㐀'..='䶿'|'𠮟'))
    {
        if let Some(n) = index.kanji.get(&ch) {
            hardest = Some(hardest.unwrap_or(5u8).min(*n));
        }
    }
    // Compare ranks, not counts. Count each corpus once even when it lists
    // several spellings or parts of speech for the same reading.
    let mut ranks = HashMap::<String, u64>::new();
    if has_meta {
        let mut stmt = db.prepare_cached("SELECT dict,reading,info FROM meta m LEFT JOIN preferences p ON p.title=m.dict
            WHERE term=? AND kind='freq' AND dict IN ('CC100','BCCWJ','JPDBv2㋕') AND COALESCE(p.enabled,1)=1")?;
        let mut rows = stmt.query([raw])?;
        while let Some(row) = rows.next()? {
            let kana = row.get::<_, Option<String>>(1)?.unwrap_or_default();
            if !reading.is_empty() && !kana.is_empty() && normalize(&kana) != reading {
                continue;
            }
            let Ok(info) = serde_json::from_str::<Value>(&row.get::<_, String>(2)?) else {
                continue;
            };
            let freq = &info["frequency"];
            if let Some(n) = freq
                .as_u64()
                .or_else(|| freq["value"].as_u64())
                .filter(|n| *n > 0)
            {
                ranks
                    .entry(row.get(0)?)
                    .and_modify(|old| *old = (*old).min(n))
                    .or_insert(n);
            }
        }
    }
    let mut ranks: Vec<_> = ranks.into_values().collect();
    ranks.sort_unstable();
    let rank = ranks.get(ranks.len() / 2);
    let tier = match rank {
        Some(0..=800) => 5,
        Some(801..=1600) => 4,
        Some(1601..=4100) => 3,
        Some(4101..=10000) => 2,
        Some(_) => 1,
        // An idiom may not have a corpus rank. Show a reading difficulty
        // only if a particle joins multiple kanji from the reference.
        None if word.contains(['を', 'に', 'が', 'の'])
            && word.chars().filter(|c| index.kanji.contains_key(c)).count() >= 2 =>
        {
            return Ok(hardest);
        }
        None => return Ok(None),
    };
    Ok(Some(tier.min(hardest.unwrap_or(5))))
}

fn frequency(word:&str)->Option<u32>{
    let nfkc = icu_normalizer::ComposingNormalizer::new_nfkc();
    let normalized = nfkc.normalize(word.trim());
    static RANKS:OnceLock<HashMap<&'static str,u32>>=OnceLock::new();
    RANKS.get_or_init(||include_str!("../../src/frequency.tsv").lines().filter_map(|row|{
        let (form,rank)=row.split_once('\t')?;
        Some((form,rank.parse().ok()?))
    }).collect()).get(normalized.as_ref()).copied()
}
pub fn enrich(db: &Connection, entries: &mut [Value]) -> Result<()> {
    let idx = reference();
    let mut estimates = HashMap::new();
    let has_meta = db.prepare("SELECT 1 FROM meta LIMIT 1")?.exists([])?;
    for row in entries {
        if row["kind"]=="term" {
            let raw = text(row,"term");
            let reading = normalize(text(row,"reading"));
            let word = normalize(raw);
            let matches = reading.is_empty() || !idx.spelling.contains_key(&word)
                || idx.words.contains_key(&(word,reading));
            if matches && !text(row,"source").starts_with("JMnedict") {
                row["frequency"]=json!(frequency(raw));
            }
        }
        if matches!(row["overrideLevel"].as_str(),Some("N5"|"N4"|"N3"|"N2"|"N1")) {
            row["level"]=row["overrideLevel"].clone();
            row["levelSource"]=json!("manual");
            row["levelEstimated"]=json!(false);
            continue;
        }
        let raw = text(row, "term");
        let word = normalize(raw);
        let reading = normalize(text(row, "reading"));
        let kind = text(row, "kind");
        let level = match kind {
            "grammar" => idx
                .grammar
                .get(word.trim_start_matches(['～', '〜', '~']))
                .copied(),
            "kanji" if word.chars().count() == 1 => {
                idx.kanji.get(&word.chars().next().unwrap()).copied()
            }
            "term" if reading.is_empty() => idx.spelling.get(&word).copied().filter(|v| *v > 0),
            "term" => idx.words.get(&(word.clone(), reading.clone())).copied(),
            _ => None,
        };
        if let Some(n) = level {
            row["level"] = json!(format!("N{n}"));
            row["levelSource"]=json!("reference");
        } else if row["level"].as_str().is_some_and(|v|!v.is_empty()) {
            row["levelSource"]=json!("dictionary");
        } else if kind == "term" && !text(row, "source").starts_with("JMnedict") && !word.is_empty()
        {
            let key = (raw.to_owned(), reading.clone());
            let level = if let Some(v) = estimates.get(&key) {
                *v
            } else {
                let v = estimate(db, raw, &reading, &word, idx, has_meta)?;
                estimates.insert(key, v);
                v
            };
            if let Some(n) = level {
                row["level"] = json!(format!("N{n}"));
                row["levelEstimated"] = json!(true);
                row["levelSource"]=json!("estimated");
            }
        }
    }
    Ok(())
}

#[test]
fn reference_and_estimates_are_distinct() -> Result<()> {
    let c = Connection::open_in_memory()?;
    c.execute_batch(
        "CREATE TABLE meta(term,reading,dict,info,kind);CREATE TABLE preferences(title,enabled);
        INSERT INTO meta VALUES('専念','せんねん','CC100','{\"frequency\":6482}','freq');",
    )?;
    let mut rows = json!([
        {"term":"会う","reading":"アウ","kind":"term"},
        {"term":"専念","reading":"せんねん","kind":"term"},
        {"term":"敵に背を見せる","kind":"term"},
        {"term":"専念","kind":"term","level":"N3"},
        {"term":"太郎","source":"JMnedict","kind":"term"},
        {"term":"会う","reading":"べつ","kind":"term"}
    ]);
    enrich(&c, rows.as_array_mut().unwrap())?;
    assert!(rows[0]["frequency"].as_u64().is_some());
    assert!(rows[4]["frequency"].is_null() && rows[5]["frequency"].is_null());
    assert_eq!(frequency("分かる"), frequency("わかる"));
    assert_ne!(frequency("箸"),frequency("橋"));
    assert_eq!(frequency("生"),None);
    assert!(frequency("テレビ").is_some());
    assert_eq!(frequency(" ﾃﾚﾋﾞ "), frequency("テレビ"));
    assert_eq!(rows[0]["level"], "N5");
    assert_eq!(rows[1]["level"], "N2");
    assert_eq!(rows[1]["levelEstimated"], true);
    assert_eq!(rows[2]["levelEstimated"], true);
    assert_eq!(rows[3]["level"], "N3");
    assert!(rows[4]["level"].is_null() && rows[5]["level"].is_null());
    Ok(())
}
