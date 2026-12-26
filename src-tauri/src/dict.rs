use super::{rows, stamp};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::{fs::File, io::Read, path::Path};
const SCHEMA:&str="
CREATE TABLE IF NOT EXISTS removed_packages(title TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS level_owner(title TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS packages(title TEXT PRIMARY KEY, revision TEXT, entries INTEGER, imported INTEGER);
CREATE TABLE IF NOT EXISTS preferences(title TEXT PRIMARY KEY,priority INTEGER NOT NULL,enabled INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS terms(term TEXT,reading TEXT,definition TEXT,dict TEXT,refid TEXT,score INTEGER,kind TEXT);
CREATE TABLE IF NOT EXISTS term_details(refid TEXT PRIMARY KEY,dict TEXT NOT NULL,details TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS import_log(file TEXT PRIMARY KEY, result TEXT, total INTEGER, stamp INTEGER);
CREATE INDEX IF NOT EXISTS grammar_key ON terms(term) WHERE kind='grammar';
CREATE INDEX IF NOT EXISTS term_key ON terms(term);
CREATE INDEX IF NOT EXISTS read_key ON terms(reading);
CREATE TABLE IF NOT EXISTS meta(term TEXT,reading TEXT,kind TEXT,dict TEXT,info TEXT);
CREATE INDEX IF NOT EXISTS meta_key ON meta(term);
CREATE TABLE IF NOT EXISTS levels(term TEXT,reading TEXT,level TEXT,PRIMARY KEY(term,reading));
";
fn create_schema(c: &Connection) -> Result<()> {
    c.execute_batch(SCHEMA)?;
    c.execute_batch(super::dict_art::SCHEMA)?;
    Ok(())
}
pub fn db(root: &Path) -> Result<Connection> {
    let c = Connection::open(root.join("lexicon.sqlite"))?;
    c.busy_timeout(std::time::Duration::from_secs(15))?;
    c.execute_batch(
        "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;PRAGMA cache_size=-65536;",
    )?;
    create_schema(&c)?;
    if !c.prepare("SELECT 1 FROM preferences LIMIT 1")?.exists([])? {
        defaults(&c)?;
    }
    Ok(c)
}
fn defaults(c: &Connection) -> Result<()> {
    c.execute(
        "INSERT OR IGNORE INTO preferences(title,priority,enabled)
       SELECT json_extract(value,'$.title'),key,json_extract(value,'$.enabled')
       FROM json_each(?1)",
        [include_str!("dictionaries.json")],
    )?;
    Ok(())
}
pub(super) fn plain(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Array(a) => a
            .iter()
            .map(plain)
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" · "),
        Value::Object(o) => {
            if matches!(
                v["data"]["content"].as_str(),
                Some("examples" | "references" | "refGlosses")
            ) {
                return String::new();
            }
            if v["tag"] == "br" {
                return "\n".into();
            }
            o.get("content")
                .or(o.get("text"))
                .map(plain)
                .unwrap_or_default()
        }
        _ => String::new(),
    }
}
// Keep auxiliary material keyed to the original sense, never to the spelling.
// Do not put markup or the bilingual examples in the card's definition.
fn detail_parts(v: &Value, examples: &mut Vec<Value>, notes: &mut Vec<String>) {
    if let Some(nodes) = v.as_array() {
        for node in nodes {
            detail_parts(node, examples, notes);
        }
        return;
    }
    let Some(content) = v.get("content") else {
        return;
    };
    match v["data"]["content"].as_str() {
        Some("examples") => {
            let mut last_ja = None;
            for node in content
                .as_array()
                .map(Vec::as_slice)
                .unwrap_or(std::slice::from_ref(content))
            {
                let text = plain(node);
                if text.trim().is_empty() {
                    continue;
                }
                let lang = node["lang"].as_str().or(v["lang"].as_str()).unwrap_or("ja");
                if lang != "ja" {
                    if let Some(index) = last_ja.take() {
                        let entry: &mut Value = &mut examples[index];
                        entry["translation"] = json!(text);
                        entry["translationLang"] = json!(lang);
                        continue;
                    }
                }
                last_ja = (lang == "ja").then_some(examples.len());
                examples.push(json!({"text":text,"lang":lang}));
            }
        }
        Some("references" | "refGlosses") => {
            let note = plain(content);
            if !note.trim().is_empty() {
                notes.push(note)
            }
        }
        Some("glossary") => (),
        _ => detail_parts(content, examples, notes),
    }
}
fn details(item: &Value, tags: &str) -> Option<Value> {
    let mut examples = Vec::new();
    let mut notes = Vec::new();
    detail_parts(item, &mut examples, &mut notes);
    let tags: Vec<_> = tags
        .split_whitespace()
        .filter(|s| !s.chars().all(|c| c.is_ascii_digit()))
        .collect();
    if examples.is_empty() && notes.is_empty() && tags.is_empty() {
        return None;
    }
    Some(json!({"examples":examples,"notes":notes,"tags":tags}))
}
// Some TheKanjiMap archives put an ideographic space between the high
// and low halves of a radical. Only join a pair present in the same row.
// A half used as headword must match a single pair in that very row.
pub(crate) fn restore_kanji(raw: &str) -> Option<String> {
    use std::sync::OnceLock;
    static PAIR: OnceLock<regex::Regex> = OnceLock::new();
    let re = PAIR.get_or_init(|| {
        regex::Regex::new(r"(?i)(\\ud[89ab][0-9a-f]{2})(?:　|\\u3000)+(\\ud[cdef][0-9a-f]{2})")
            .unwrap()
    });
    let mut fixed = re.replace_all(raw, "$1$2").into_owned();
    if fixed == raw {
        return None;
    }
    let fields: Vec<&serde_json::value::RawValue> = serde_json::from_str(raw).ok()?;
    let key = fields.first()?.get().trim_matches('"');
    if key.len() == 6
        && key.to_lowercase().starts_with("\\ud")
        && serde_json::from_str::<String>(fields[0].get()).is_err()
    {
        let mut pairs = re
            .captures_iter(raw)
            .filter(|c| c[1].eq_ignore_ascii_case(key) || c[2].eq_ignore_ascii_case(key));
        let pair = pairs.next()?;
        if pairs.next().is_some() {
            return None;
        }
        fixed = fixed.replacen(key, &format!("{}{}", &pair[1], &pair[2]), 1);
    }
    serde_json::from_str::<Value>(&fixed).ok()?;
    Some(fixed)
}

fn bank<R: Read + std::io::Seek>(
    z: &mut zip::ZipArchive<R>,
    name: &str,
    pitch: bool,
    recovered: &mut u64,
) -> Result<Value> {
    let f = z.by_name(name)?;
    ensure!(f.size() <= 160_000_000, "Banco grande demais: {name}");
    let mut bytes = Vec::new();
    let expected = f.size();
    if let Err(e) = f.take(160_000_001).read_to_end(&mut bytes) {
        // These specific legacy Kotu pitch packs contain complete JSON banks with
        // mismatched CRCs. Keep the discrepancy visible, validate each record,
        // and never apply this path to definitions or other archives.
        if !pitch
            || e.kind() != std::io::ErrorKind::InvalidData
            || e.to_string() != "Invalid checksum"
            || bytes.len() as u64 != expected
        {
            return Err(e).with_context(|| format!("Falha de integridade em {name}"));
        }
        *recovered += 1;
    }
    ensure!(bytes.len() <= 160_000_000, "Limite de tamanho excedido");
    match serde_json::from_slice(&bytes) {
        Ok(data) => Ok(data),
        Err(error) if name.starts_with("kanji_bank_") => {
            // Some older packs split UTF-16 surrogate pairs between records.
            // Check the full outer sequence, then keep only fully decodable entries.
            let raw: Vec<&serde_json::value::RawValue> = serde_json::from_slice(&bytes)?;
            let mut valid = Vec::new();
            let mut repaired = std::collections::HashSet::new();
            let mut skipped = 0;
            for item in raw {
                if let Ok(entry) = serde_json::from_str::<Value>(item.get()) {
                    valid.push(entry)
                } else if let Some(row) = restore_kanji(item.get()) {
                    if repaired.insert(row.clone()) {
                        valid.push(serde_json::from_str(&row)?)
                    }
                } else {
                    skipped += 1
                }
            }
            if valid.is_empty() {
                return Err(error.into());
            }
            Ok(json!({"valid":valid,"skipped":skipped}))
        }
        Err(error) => Err(error.into()),
    }
}
pub fn import(c: &mut Connection, path: &Path) -> Result<Value> {
    let mut z = zip::ZipArchive::new(File::open(path)?)?;
    let mut recovered = 0;
    let index = bank(&mut z, "index.json", false, &mut recovered)?;
    let title = super::required(&index, "title")?;
    let rev = index["revision"].as_str().unwrap_or("0");
    ensure!(
        index["format"] == 3 || index["version"] == 3,
        "Somente Yomitan v3"
    );
    let is_level = title.to_uppercase().contains("JLPT")
        && (path.to_string_lossy().contains("Frequency") || title.to_lowercase().contains("vocab"));
    let grammar = path.to_string_lossy().contains("Grammar")
        || title.contains("文法")
        || title.contains("文型");
    let mut names = z
        .file_names()
        .filter(|s| {
            [
                "term_bank_",
                "term_meta_bank_",
                "kanji_bank_",
                "kanji_meta_bank_",
            ]
            .iter()
            .any(|p| s.starts_with(p))
                && s.ends_with(".json")
        })
        .map(str::to_owned)
        .collect::<Vec<_>>();
    names.sort();
    let pitch = index["url"] == "https://kotu.io"
        && matches!(rev, "pitch_1.0.0.1" | "pitch_1.0.1.1" | "pitch_1.0.2.1")
        && matches!(
            title,
            "NHK" | "大辞泉" | "三省堂国語辞典第八番" | "大辞林第四版" | "新明解第八版"
        )
        && names.iter().all(|name| name.starts_with("term_meta_bank_"));
    ensure!(!names.is_empty(), "Pacote sem entradas");
    let tx = c.transaction()?;
    if tx
        .prepare("SELECT 1 FROM packages WHERE title=?")?
        .exists([title])?
    {
        for table in ["terms", "meta", "term_details"] {
            tx.execute(&format!("DELETE FROM {table} WHERE dict=?"), [title])?;
        }
    }
    tx.execute("DELETE FROM removed_packages WHERE title=?", [title])?;
    if is_level {
        tx.execute("DELETE FROM levels", [])?;
        tx.execute("DELETE FROM level_owner", [])?;
        tx.execute("INSERT INTO level_owner VALUES(?)", [title])?;
    }
    let mut n = 0;
    let mut skipped = 0u64;
    {
        let mut t = tx.prepare("INSERT INTO terms VALUES (?,?,?,?,?,?,?)")?;
        let mut extra = tx.prepare("INSERT INTO term_details VALUES(?,?,?)")?;
        let mut m = tx.prepare("INSERT INTO meta VALUES (?,?,?,?,?)")?;
        let mut l = tx.prepare("INSERT OR REPLACE INTO levels VALUES(?,?,?)")?;
        for name in &names {
            let doc = bank(&mut z, name, pitch, &mut recovered)?;
            skipped += doc["skipped"].as_u64().unwrap_or(0);
            let data = doc.get("valid").unwrap_or(&doc);
            for (i, row) in data
                .as_array()
                .context("Banco inválido")?
                .iter()
                .enumerate()
            {
                if pitch && !pitch_valid(row) {
                    skipped += 1;
                    continue;
                }
                let term = row[0].as_str().context("Termo inválido")?;
                if name.contains("_meta_") {
                    let read = row[2]["reading"].as_str().unwrap_or("");
                    let info = &row[2];
                    if is_level {
                        let f = &info["frequency"];
                        let label = f["displayValue"].as_str().or(f.as_str()).unwrap_or("");
                        if let Some(level) = ["N1", "N2", "N3", "N4", "N5"]
                            .into_iter()
                            .find(|x| label.contains(x))
                        {
                            l.execute(params![term, read, level])?;
                        }
                    }
                    m.execute(params![
                        term,
                        read,
                        row[1].as_str(),
                        title,
                        info.to_string()
                    ])?;
                    n += 1;
                    continue;
                }
                let kanji = name.starts_with("kanji_");
                if row[2].as_str() == Some("forms") {
                    continue;
                }
                let readings;
                let r = if kanji {
                    readings = [row[1].as_str().unwrap_or(""), row[2].as_str().unwrap_or("")]
                        .join(" ")
                        .trim()
                        .to_string();
                    readings.as_str()
                } else {
                    row[1].as_str().filter(|x| !x.is_empty()).unwrap_or(term)
                };
                let sense = if kanji { &row[4] } else { &row[5] };
                let Some(items) = sense.as_array() else {
                    continue;
                };
                for (k, item) in items.iter().enumerate() {
                    let mut text = plain(item);
                    if text.trim().is_empty() {
                        if k != 0 || kanji {
                            continue;
                        }
                        let Some(label) = super::dict_art::image_label(items, term) else {
                            continue;
                        };
                        text = label;
                    }
                    let id = format!("{title}|{rev}|{name}|{i}|{k}");
                    if !kanji && item.is_object() {
                        let tags = if title.starts_with("JMdict") {
                            row[2].as_str().unwrap_or("")
                        } else {
                            ""
                        };
                        if let Some(parts) = details(item, tags) {
                            extra.execute(params![id, title, parts.to_string()])?;
                        }
                    }
                    t.execute(params![
                        term,
                        r,
                        text,
                        title,
                        id,
                        row[4].as_i64().unwrap_or(0),
                        if grammar {
                            "grammar"
                        } else if kanji {
                            "kanji"
                        } else {
                            "term"
                        }
                    ])?;
                    n += 1;
                }
            }
        }
    }
    ensure!(
        !pitch || skipped * 100 < n as u64,
        "Pacote de acento tonal inconsistente"
    );
    if n == 0 {
        bail!("Nenhuma entrada compatível")
    }
    tx.execute(
        "INSERT OR REPLACE INTO packages VALUES(?,?,?,?)",
        params![
            title,
            if recovered > 0 {
                format!("{rev} · CRC divergente")
            } else {
                rev.to_owned()
            },
            n,
            stamp()
        ],
    )?;
    let figures = super::dict_art::index(&tx, &mut z, title, rev)?;
    tx.commit()?;
    Ok(
        json!({"title":title,"count":n,"skipped":skipped,"recovered":recovered,"images":figures["images"],"missingImages":figures["missing"]}),
    )
}
pub fn remove(root: &Path, p: &Value) -> Result<Value> {
    let _guard = super::components::DICTIONARIES.try_lock()
        .map_err(|_| anyhow::anyhow!("Aguarde a instalação dos dicionários."))?;
    let mut c = db(root)?;
    let title = super::required(p, "title")?;
    if p["restore"] == true {
        c.execute("DELETE FROM removed_packages WHERE title=?", [title])?;
        return Ok(json!(true));
    }
    let revision = p["revision"].as_str().context("Revisão ausente.")?;
    remove_index(&mut c, title, revision)?;
    let article = super::articles::dest(root, title, revision);
    let pending = std::fs::remove_file(&article).is_err_and(|e| e.kind()!=std::io::ErrorKind::NotFound);
    Ok(json!({"pending":pending}))
}

fn remove_index(c: &mut Connection, title: &str, revision: &str) -> Result<()> {
    let tx = c.transaction()?;
    ensure!(tx.execute("DELETE FROM packages WHERE title=? AND revision=?", [title, revision])? == 1,
        "O dicionário mudou. Atualize a lista antes de excluir.");
    tx.execute("DELETE FROM lex_figures WHERE art IN (SELECT id FROM lex_art WHERE dict=?)", [title])?;
    for table in ["lex_art", "term_details", "terms", "meta"] {
        tx.execute(&format!("DELETE FROM {table} WHERE dict=?"), [title])?;
    }
    tx.execute("DELETE FROM preferences WHERE title=?", [title])?;
    tx.execute("DELETE FROM import_log WHERE total IS NOT NULL AND (result=?1 OR substr(result,1,length(?1)+3)=?1||' · ')", [title])?;
    if title=="JLPT" || tx.prepare("SELECT 1 FROM level_owner WHERE title=?")?.exists([title])? {
        tx.execute("DELETE FROM levels", [])?;
        tx.execute("DELETE FROM level_owner", [])?;
    }
    // Local opt-out, never an instruction for a peer to erase its own data.
    tx.execute("INSERT OR IGNORE INTO removed_packages VALUES(?)", [title])?;
    tx.commit()?;
    Ok(())
}

pub fn list(c: &Connection) -> Result<Value> {
    rows(
        c,
        "SELECT d.*,COALESCE(p.enabled,1) enabled FROM packages d LEFT JOIN preferences p ON d.title=p.title ORDER BY COALESCE(p.priority,100000),d.title",
        [],
    )
}
pub fn configure(c: &mut Connection, p: &Value) -> Result<Value> {
    if p["reset"] == true {
        let tx = c.transaction()?;
        tx.execute("DELETE FROM preferences", [])?;
        defaults(&tx)?;
        tx.commit()?;
        return Ok(json!(true));
    }
    let list = p["items"].as_array().context("Escolha os dicionários")?;
    let tx = c.transaction()?;
    ensure!(
        tx.query_row("SELECT COUNT(*) FROM packages", [], |r| r.get::<_, i64>(0))? as usize
            == list.len(),
        "A lista mudou. Abra os dicionários novamente."
    );
    tx.execute("DELETE FROM preferences", [])?;
    for (index, item) in list.iter().enumerate() {
        let key = super::required(item, "title")?;
        let enabled = item["enabled"]
            .as_i64()
            .filter(|v| (0..=1).contains(v))
            .context("Estado inválido")?;
        ensure!(
            tx.execute(
                "INSERT INTO preferences SELECT title,?,? FROM packages WHERE title=?",
                params![index as i64, enabled, key]
            )? == 1,
            "Dicionário ausente"
        );
    }
    tx.commit()?;
    Ok(json!(true))
}
fn pitch_valid(row: &Value) -> bool {
    let Some(reading) = row[2]["reading"].as_str() else {
        return false;
    };
    row[1] == "pitch"
        && row[0]
            .as_str()
            .is_some_and(|v| !v.trim().is_empty() && v.len() < 1000)
        && !reading.trim().is_empty()
        && reading.len() < 1000
        && row[2]["pitches"].as_array().is_some_and(|v| {
            !v.is_empty()
                && v.iter().all(|x| {
                    x["position"]
                        .as_u64()
                        .is_some_and(|n| n <= reading.chars().count() as u64)
                })
        })
}
use super::inflection::variants;
pub fn search(c: &Connection, q: &str, prefix: bool) -> Result<Value> {
    ensure!(q.chars().count() <= 120, "Use um trecho mais curto");
    if q.is_empty() {
        return Ok(json!([]));
    }
    let mut all = Vec::new();
    let mut seen = std::collections::HashSet::new();
    // A single kana can match hundreds of homophones. A row limit would
    // silently drop later dictionaries and cut off senses of the same entry.
    let mut sql = c.prepare_cached(
        "SELECT t.term,t.reading,t.definition,t.dict,t.refid,t.kind,
          CASE WHEN NOT EXISTS(SELECT 1 FROM preferences WHERE title='JLPT' AND enabled=0)
            THEN (SELECT level FROM levels WHERE term=t.term AND reading=t.reading) END AS jlpt
         FROM terms t LEFT JOIN preferences p ON p.title=t.dict
         WHERE (t.term=?1 OR t.reading=?1) AND COALESCE(p.enabled,1)=1
         ORDER BY (t.term=?1) DESC,COALESCE(p.priority,100000),t.dict,t.score DESC,jlpt DESC,t.rowid"
    )?;
    let mut lengths = vec![q.chars().count()];
    if prefix {
        lengths = (1..=lengths[0].min(24)).rev().collect();
    }
    let mut peripheral = Vec::new();
    // Scan every boundary. An entry for a phrase must not shadow a word
    // inside it. Longest-first also preserves the full span of a conjugation
    // when a shorter prefix yields the same dictionary key.
    let mut queried = std::collections::HashSet::new();
    for len in lengths {
        let surface = q.chars().take(len).collect::<String>();
        let short_kana = len == 1 && !all.is_empty()
            && matches!(surface.chars().next(), Some('ぁ'..='ヿ'));
        for v in variants(&surface) {
            if !queried.insert(v.clone()) {
                continue;
            }
            let found=sql.query_map([&v],|r|Ok(json!({"term":r.get::<_,String>(0)?,"reading":r.get::<_,String>(1)?,"definition":r.get::<_,String>(2)?,"source":r.get::<_,String>(3)?,"ref":r.get::<_,String>(4)?,"kind":r.get::<_,String>(5)?,"level":r.get::<_,Option<String>>(6)?,"surface":surface})))?;
            for f in found {
                let x = f?;
                // A final one-kana alternative should not expand into every
                // homophone of that reading when a longer result exists.
                if short_kana && x["term"] != v {
                    continue;
                }
                if !seen.insert(x["ref"].to_string()) {
                    continue;
                }
                let dict = x["source"].as_str().unwrap_or("");
                if prefix
                    && (dict.starts_with("Pixiv")
                        || dict.starts_with("JMnedict")
                        || x["kind"] == "kanji")
                {
                    peripheral.push(x);
                } else {
                    all.push(x)
                }
            }
        }
    }
    all.extend(peripheral);
    let best = all
        .first()
        .and_then(|x| x["surface"].as_str())
        .map(|s| s.chars().count())
        .unwrap_or(0);
    let prefs = list(c)?;
    let order: std::collections::HashMap<&str, usize> = prefs
        .as_array()
        .unwrap()
        .iter()
        .enumerate()
        .map(|(i, v)| (v["title"].as_str().unwrap(), i))
        .collect();
    all.sort_by_key(|x| {
        (
            x["surface"].as_str().unwrap_or("").chars().count() != best,
            std::cmp::Reverse(x["surface"].as_str().unwrap_or("").chars().count()),
            order
                .get(x["source"].as_str().unwrap_or(""))
                .copied()
                .unwrap_or(usize::MAX),
        )
    });
    let mut extra = c.prepare_cached("SELECT details FROM term_details WHERE refid=?")?;
    let mut images =
        c.prepare_cached("SELECT art,caption,small FROM lex_figures WHERE refid=? ORDER BY art")?;
    for entry in &mut all {
        let figures=images.query_map([entry["ref"].as_str().unwrap_or("")],|r|Ok(json!({"id":r.get::<_,i64>(0)?,"caption":r.get::<_,String>(1)?,"icon":r.get::<_,bool>(2)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
        if !figures.is_empty() {
            entry["images"] = json!(figures)
        }
        let raw: Option<String> = extra
            .query_row([entry["ref"].as_str().unwrap_or("")], |r| r.get(0))
            .optional()?;
        if let Some(data) = raw {
            entry["details"] = serde_json::from_str(&data)?;
        }
    }
    super::level::enrich(c, &mut all)?;
    Ok(Value::Array(all))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn delete_only_the_confirmed_dictionary() -> Result<()> {
        let mut c = Connection::open_in_memory()?;
        create_schema(&c)?;
        c.execute_batch("INSERT INTO packages VALUES ('A','v',1,0),('B','v',1,0);
            INSERT INTO preferences VALUES ('A',1,0),('B',2,1);
            INSERT INTO terms(dict,term) VALUES('A','猫'),('B','猫');
            INSERT INTO meta(dict) VALUES('A');
            INSERT INTO term_details VALUES('ref','A','{}');
            INSERT INTO lex_art VALUES(1,'A','cat','image/png',x'00');
            INSERT INTO lex_figures VALUES('ref',1,'',0);
            INSERT INTO import_log VALUES('a.zip','A · teste',1,0);")?;
        assert!(remove_index(&mut c, "A", "old").is_err());
        assert_eq!(list(&c)?.as_array().unwrap().len(), 2);
        remove_index(&mut c, "A", "v")?;
        for table in ["meta","term_details","lex_figures","lex_art","import_log"] {
            assert!(!c.prepare(&format!("SELECT 1 FROM {table}"))?.exists([])?);
        }
        assert!(c.prepare("SELECT 1 FROM removed_packages WHERE title='A'")?.exists([])?);
        assert!(!c.prepare("SELECT 1 FROM terms WHERE dict='A'")?.exists([])?);
        assert!(c.prepare("SELECT 1 FROM terms WHERE dict='B'")?.exists([])?);
        assert_eq!(list(&c)?[0]["title"], "B");
        Ok(())
    }
    #[test]
    fn personal_order_and_activation() -> Result<()> {
        let c = Connection::open_in_memory()?;
        create_schema(&c)?;
        defaults(&c)?;
        c.execute(
            "INSERT INTO packages SELECT title,'v',1,0 FROM preferences",
            [],
        )?;
        let all = list(&c)?;
        assert_eq!(all.as_array().unwrap().len(), 50);
        for (i, row) in all.as_array().unwrap().iter().enumerate() {
            assert_eq!(row["enabled"], i64::from(matches!(i+1,1..=12|27|31..=50)));
        }
        for (index, title) in [
            (1, "デジタル大辞泉"),
            (2, "JMnedict [2024-11-23]"),
            (3, "Pixiv [2024-08-01]"),
            (27, "YOJI-JUKUGO"),
            (45, "NHK"),
            (50, "JMdict [2024-12-20]"),
        ] {
            assert_eq!(all[index - 1]["title"], title);
        }
        Ok(())
    }
    #[test]
    fn dictionary_priority_and_disabling() -> Result<()> {
        let mut db = Connection::open_in_memory()?;
        create_schema(&db)?;
        db.execute_batch("INSERT INTO packages VALUES('A','v',1,1),('B','v',1,1);INSERT INTO terms VALUES('朝','あさ','morning','A','a',0,'term'),('朝','あさ','mañana','B','b',0,'term');")?;
        let mut prefs = json!({"items":[{"title":"B","enabled":1},{"title":"A","enabled":1}]});
        configure(&mut db, &prefs)?;
        let all = search(&db, "朝の光", true)?;
        assert_eq!(all[0]["source"], "B");
        assert_eq!(all[1]["source"], "A");
        prefs["items"][0]["enabled"] = json!(0);
        configure(&mut db, &prefs)?;
        assert_eq!(search(&db, "朝", false)?.as_array().unwrap().len(), 1);
        prefs["items"][1]["title"] = json!("B");
        assert!(configure(&mut db, &prefs).is_err());
        assert_eq!(search(&db, "朝", false)?[0]["source"], "A");
        configure(&mut db, &json!({"reset":true}))?;
        assert_eq!(search(&db, "朝", false)?.as_array().unwrap().len(), 2);
        Ok(())
    }
    #[test]
    fn rejects_empty_and_impossible_pitch() {
        assert!(!pitch_valid(
            &json!(["朝","pitch",{"reading":"","pitches":[{"position":1}]}])
        ));
        assert!(!pitch_valid(
            &json!(["朝","pitch",{"reading":"あさ","pitches":[{"position":3}]}])
        ));
        assert!(pitch_valid(
            &json!(["朝","pitch",{"reading":"あさ","pitches":[{"position":1}]}])
        ));
    }
    #[test]
    fn prioritize_headwords() -> Result<()> {
        let db = Connection::open_in_memory()?;
        create_schema(&db)?;
        db.execute_batch("INSERT INTO terms VALUES('海の','うみの','tag','Pixiv [test]','a',55,'term'),('海','うみ','sea','JMdict','b',0,'term'),('海辺','うみべ','coast','JMdict','c',0,'term');")?;
        let result = search(&db, "海のそば", true)?;
        assert_eq!(result[0]["term"], "海");
        assert_eq!(result[1]["term"], "海の");
        let longer = search(&db, "海辺の朝", true)?;
        assert_eq!(longer[0]["term"], "海辺");
        assert_eq!(longer[1]["term"], "海");
        assert_eq!(longer[1]["surface"], "海");
        assert_eq!(search(&db, "海の", false)?[0]["term"], "海の");
        Ok(())
    }
    #[test]
    fn scan_preserves_intermediate_words_and_deduplicates_lemmas() -> Result<()> {
        let c = Connection::open_in_memory()?;
        create_schema(&c)?;
        c.execute_batch("INSERT INTO terms VALUES
            ('将来の夢','しょうらいのゆめ','dream','Pixiv','a',0,'term'),
            ('将来の夢','しょうらいのゆめ','dream','JMdict','b',0,'term'),
            ('将来','しょうらい','future','国語','c',0,'term'),
            ('将来','しょうらい','future','JMdict','d',0,'term'),
            ('将','しょう','general','国語','e',0,'term'),
            ('将来の夢は','x','off','Off','f',0,'term'),
            ('読む','よむ','read','国語','g',0,'term'),
            ('よむ','よむ','read','国語','h',0,'term'),
            ('よ','よ','yo','国語','i',0,'term');
            INSERT INTO preferences VALUES('Off',0,0);")?;
        let rows = search(&c, "将来の夢は週刊少年ジャンプまたはマーベルコミックスの編集者", true)?;
        let spans: Vec<_> = rows.as_array().unwrap().iter().map(|r| r["surface"].as_str().unwrap()).collect();
        assert_eq!(spans, ["将来の夢", "将来の夢", "将来", "将来", "将"]);
        assert_eq!(search(&c, "将来の夢", false)?.as_array().unwrap().len(), 2);
        let folded = search(&c, "ショウライ", true)?;
        assert_eq!(folded[0]["term"], "将来");
        assert_eq!(folded[0]["surface"], "ショウライ");
        let read = search(&c, "読んでいましたが", true)?;
        assert_eq!(read.as_array().unwrap().len(), 1);
        assert_eq!(read[0]["surface"], "読んでいました");
        let kana = search(&c, "よむよ", true)?;
        assert_eq!(kana[2]["surface"], "よ");
        Ok(())
    }
    #[test]
    #[ignore = "requires a local Yomitan collection with JMdict"]
    fn installed_prefixes() -> Result<()> {
        let path = std::env::var("NAGI_TEST_LEXICON")?;
        let db = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let result = search(&db, "将来の夢は週刊少年ジャンプまたはマーベルコミックスの編集者", true)?;
        let rows = result.as_array().unwrap();
        for term in ["将来の夢", "将来", "将"] {
            assert!(rows.iter().any(|r| r["term"] == term && r["surface"] == term));
        }
        assert!(rows.iter().any(|r| r["term"] == "将来" && r["reading"] == "しょうらい"));
        Ok(())
    }
    #[test]
    fn flexion() {
        for (a, b) in [
            ("電話をかけた", "電話をかける"),
            ("諦めた", "諦める"),
            ("歩いた", "歩く"),
            ("読んだ", "読む"),
            ("使われてきた", "使う"),
            ("食べれる", "食べる"),
            ("書かれていた", "書く"),
        ] {
            assert!(variants(a).iter().any(|w| w == b))
        }
    }
    #[test]
    fn bilingual_examples_are_bound_to_their_sense() -> Result<()> {
        let item = json!({"content":[{"data":{"content":"glossary"},"content":"use"},
          {"data":{"content":"examples"},"lang":"ja","content":[
            {"content":"使う。"},{"lang":"en","content":"Use."},{"content":"使え。"}]},
          {"data":{"content":"references"},"content":"用いる"}]});
        let parts = details(&item, "1 v5u vt").unwrap();
        assert_eq!(plain(&item), "use");
        assert_eq!(parts["examples"][0]["translation"], "Use.");
        assert_eq!(parts["examples"][1]["text"], "使え。");
        assert_eq!(parts["tags"], json!(["v5u", "vt"]));
        assert_eq!(parts["notes"], json!(["用いる"]));
        let c = Connection::open_in_memory()?;
        create_schema(&c)?;
        c.execute_batch("INSERT INTO terms VALUES('使う','つかう','use','A','one',2,'term'),('使う','つかう','employ','A','two',1,'term')")?;
        c.execute(
            "INSERT INTO term_details VALUES('one','A',?)",
            [parts.to_string()],
        )?;
        let result = search(&c, "使う", false)?;
        assert_eq!(result[0]["details"], parts);
        assert!(result[1].get("details").is_none());
        Ok(())
    }
    #[test]
    fn all_senses_survive_a_common_reading() -> Result<()> {
        let c = Connection::open_in_memory()?;
        create_schema(&c)?;
        c.execute_batch(
            "WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<310)
            INSERT INTO terms SELECT '甲','こう','def ' || i,'A','A' || i,0,'term' FROM n;
            INSERT INTO terms VALUES('甲','こう','last','B','B',0,'term');",
        )?;
        let result = search(&c, "こう", false)?;
        assert_eq!(result.as_array().unwrap().len(), 311);
        assert_eq!(result[310]["source"], "B");
        Ok(())
    }
    #[test]
    fn reconstructs_only_matching_radical_pairs() {
        let a = restore_kanji(r#"["\ud840","","","",["人 \ud840　\udda2"]]"#).unwrap();
        let b = restore_kanji(r#"["\udda2","","","",["人 \ud840\u3000\udda2"]]"#).unwrap();
        assert_eq!(a, b);
        assert!(restore_kanji(r#"["\ud841","","","",["人 \ud840　\udda2"]]"#).is_none());
    }
    #[test]
    fn gloss() {
        assert_eq!(
            plain(
                &json!({"content":[{"data":{"content":"glossary"},"content":[{"tag":"li","content":"sea"},{"tag":"li","content":"ocean"}]},{"data":{"content":"examples"},"content":"example"}]})
            ),
            "sea · ocean"
        );
    }
}
