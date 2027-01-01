//! Portable exchange. Only named fields from the live schema can be inserted.
//! No SQL, filesystem paths or executable templates from the archive are used.
use super::*;
use rusqlite::{TransactionBehavior, types::Value as Sql};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs::{self, File},
    io::{Read, Write},
};
use uuid::Uuid;
use zip::{ZipArchive, ZipWriter, write::SimpleFileOptions};

const TABLES: &[&str] = &[
    "works",
    "cards",
    "tags",
    "card_extras",
    "card_format",
    "anki_notes",
    "anki_media",
    "examples",
    "anki_context",
    "card_study",
    "review_void",
    "reviews",
    "review_context",
    "review_examples",
    "review_policies",
    "review_skills",
    "catalog",
    "identifications",
    "tracking",
    "annotations",
    "narration",
    "passages",
    "pages",
    "sessions",
    "session_metrics",
    "settings",
];
fn files(table: &str) -> &'static [&'static str] {
    match table {
        "works" => &["path", "cover", "subtitle"],
        "cards" => &["word_audio"],
        "examples" => &["image", "voice"],
        "narration" | "anki_media" => &["path"],
        "identifications" => &["cover"],
        _ => &[],
    }
}
fn export_data(c: &Connection, p: &Value) -> Result<Value> {
    let tx = c.unchecked_transaction()?;
    let history = p["progress"] == true;
    let deck = text(p, "deck");
    let query = if deck == "*" {
        "1"
    } else if deck.is_empty() {
        "0"
    } else {
        "deck=?1 OR substr(deck,1,length(?1)+2)=?1||'::'"
    };
    tx.execute_batch("DROP TABLE IF EXISTS temp.take_card;DROP TABLE IF EXISTS temp.take_work;DROP TABLE IF EXISTS temp.take_book;
 CREATE TEMP TABLE take_card(id TEXT PRIMARY KEY);
 CREATE TEMP TABLE take_work(id TEXT PRIMARY KEY);
 CREATE TEMP TABLE take_book(id TEXT PRIMARY KEY);")?;
    let sql = format!(
        "INSERT INTO take_card SELECT id FROM cards WHERE ({query}) AND id NOT IN (SELECT card FROM card_trash)"
    );
    if query.contains('?') {
        tx.execute(&sql, [deck])?;
    } else {
        tx.execute(&sql, [])?;
    }
    tx.execute("INSERT INTO take_book SELECT id FROM works WHERE id IN (SELECT value FROM json_each(?)) AND path<>''",[p["works"].to_string()])?;
    tx.execute_batch("INSERT INTO take_work SELECT id FROM take_book UNION SELECT work FROM examples WHERE card IN take_card;")?;
    if history {
        tx.execute_batch("INSERT OR IGNORE INTO take_work SELECT work FROM sessions UNION SELECT work FROM tracking UNION SELECT id FROM works WHERE position>0 OR progress<>'' OR status='Concluída';")?;
    }
    let mut data =
        json!({"format":if tx.prepare("SELECT 1 FROM review_void WHERE card IN take_card")?.exists([])? {"nagi/2"}else{"nagi/1"},"stamp":stamp(),"options":p["options"],"progress":history});
    for table in TABLES {
        let filter = match *table {
            "works" => "id IN take_work",
            "cards" => "id IN take_card",
            "tags" | "card_format" | "card_extras" | "anki_notes" | "examples" | "card_study" | "review_void" | "reviews" => "card IN take_card",
            "anki_context" => "example IN (SELECT id FROM examples WHERE card IN take_card)",
            "review_examples" | "review_context" | "review_policies" | "review_skills" => "review IN (SELECT id FROM reviews WHERE card IN take_card)",
            "anki_media" if p["media"] == true => {
                "guid IN (SELECT guid FROM anki_notes WHERE card IN take_card)"
            }
            "narration" | "passages" | "pages" | "annotations" => "work IN take_book",
            "catalog" | "identifications" => "work IN take_work",
            "tracking" | "sessions" if history => "work IN take_work",
            "session_metrics" if history => {
                "session IN (SELECT id FROM sessions WHERE work IN take_work)"
            }
            "settings" => {
                "key LIKE 'suspended:%' AND substr(key,11) IN take_card OR key LIKE 'learn:deck:%' OR key='review.schedule'"
            }
            _ => "0",
        };
        data[*table] = rows(&tx, &format!("SELECT * FROM {table} WHERE {filter}"), [])?;
    }
    data["settings"].as_array_mut().unwrap().retain(|s| {
        let k = text(s, "key");
        !k.starts_with("learn:deck:")
            || deck == "*"
            || (!deck.is_empty() && (k[11..] == *deck || k[11..].starts_with(&format!("{deck}::"))))
    });
    let selected = rows(&tx, "SELECT id FROM take_book", [])?;
    let ids: HashSet<_> = selected
        .as_array()
        .unwrap()
        .iter()
        .map(|r| text(r, "id"))
        .collect();
    for work in data["works"].as_array_mut().unwrap() {
        let hint = crate::editorial::navigation::hint(&tx, text(work, "id"))?;
        if hint.is_object() {
            work["story"] = hint;
        }
        if !ids.contains(text(work, "id")) {
            work["path"] = json!("");
            work["subtitle"] = json!("");
        }
        if !history {
            work["position"] = json!(0);
            work["progress"] = json!("");
            work["status"] = json!("Em andamento");
        }
    }
    // Do not package raw local paths, file history, or preferences unrelated to the selection.
    for item in data["annotations"].as_array_mut().unwrap().iter_mut() {
        if text(item, "value").contains(":\\") {
            item["value"] = json!("");
        }
    }
    tx.commit()?;
    Ok(data)
}
pub fn write(root: &Path, c: &Connection, p: &Value, dest: &Path) -> Result<Value> {
    let mut data = export_data(c, p)?;
    if text(p,"deck").is_empty() && p["progress"]!=true && p["works"].as_array().is_none_or(|v| v.is_empty()) && (p["dictionary"]==true || p["voiceBank"]==true) {
        data["resourcesOnly"] = json!(true);
    }
    if text(p,"deck").is_empty() && p["progress"]!=true && p["works"].as_array().is_some_and(|v| !v.is_empty()) && p["dictionary"]!=true && p["voiceBank"]!=true {
        data["worksOnly"] = json!(true);
        data["options"] = json!({});
        data["settings"] = json!([]);
    }
    let mut assets = BTreeMap::<String, String>::new();
    let mut missing = 0;
    for &t in TABLES {
        for row in data[t].as_array_mut().unwrap() {
            for &key in files(t) {
                let raw = text(row, key);
                if raw.is_empty() {
                    continue;
                }
                let main = t == "works" && key == "path";
                let path = Path::new(raw);
                let include = main
                    || t == "narration"
                    || (t == "works" && key == "subtitle")
                    || p["media"] == true;
                if !include || !path.is_file() {
                    ensure!(!main, "Obra indisponível. Confira {}", text(row, "title"));
                    if include {
                        missing += 1;
                    }
                    row[key] = json!("");
                    continue;
                }
                let ext = path
                    .extension()
                    .and_then(|x| x.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                ensure!(
                    valid_extension(&ext),
                    "Formato de mídia não suportado no pacote: {ext}"
                );
                let i = assets.len();
                let entry = assets
                    .entry(raw.to_string())
                    .or_insert_with(|| format!("media/{i}.{ext}"));
                row[key] = json!(entry);
            }
        }
    }
    let temp = dest.with_file_name(format!(".{}.part", Uuid::new_v4()));
    let dictfile = root.join(format!("{}.sqlite", Uuid::new_v4()));
    let result = (|| -> Result<Value> {
        let mut zip = ZipWriter::new(File::create_new(&temp)?);
        let stored = SimpleFileOptions::default()
            .last_modified_time(zip::DateTime::default())
            .large_file(true)
            .compression_method(zip::CompressionMethod::Stored);
        for (path, entry) in &assets {
            zip.start_file(entry, stored)?;
            std::io::copy(&mut File::open(path)?, &mut zip)?;
        }
        if p["dictionary"] == true {
            let d = dict::db(root)?;
            // Export only searchable definitions. The original database also holds import paths.
            d.execute("ATTACH DATABASE ? AS mobile", [dictfile.to_string_lossy()])?;
            d.execute_batch("CREATE TABLE mobile.preferences AS SELECT title,priority,enabled FROM main.preferences;
       CREATE TABLE mobile.packages AS SELECT title,revision,entries FROM main.packages;
       CREATE TABLE mobile.terms AS SELECT term,reading,definition,dict,score FROM main.terms;
       CREATE TABLE mobile.meta AS SELECT term,reading,kind,dict,info FROM main.meta;
       CREATE INDEX mobile.meta_idx ON meta(term);
       CREATE INDEX mobile.term_idx ON terms(term);CREATE INDEX mobile.read_idx ON terms(reading);DETACH DATABASE mobile;")?;
            zip.start_file("dictionary.sqlite", stored)?;
            std::io::copy(&mut File::open(&dictfile)?, &mut zip)?;
        }
        if p["voiceBank"] == true {
            let bank = pronunciation::mobile_bank(c)?.context("Ative o banco android.db em Configurações → Pronúncia.")?;
            zip.start_file("pronunciation.sqlite",stored)?;
            std::io::copy(&mut File::open(bank)?, &mut zip)?;
        }
        // Volatile timestamps in the manifest must not invalidate a resumable media prefix.
        zip.start_file(
            "nagi.json",
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated),
        )?;
        serde_json::to_writer(&mut zip, &data)?;
        zip.finish()?.sync_all()?;
        fs::rename(&temp, dest)?;
        Ok(
            json!({"works":data["works"].as_array().unwrap().iter().filter(|r|!text(r,"path").is_empty()).count(),"cards":data["cards"].as_array().unwrap().len(),"reviews":data["reviews"].as_array().unwrap().len(),"sessions":data["sessions"].as_array().unwrap().len(),"assets":assets.len(),"missing":missing,"bytes":fs::metadata(dest)?.len()}),
        )
    })();
    let _ = fs::remove_file(temp);
    let _ = fs::remove_file(dictfile);
    result
}
fn valid_extension(ext: &str) -> bool {
    matches!(
        ext,
        "mp3"
            | "m4a"
            | "m4b"
            | "wav"
            | "opus"
            | "ogg"
            | "webm"
            | "flac"
            | "aac"
            | "mp4"
            | "mkv"
            | "jpg"
            | "jpeg"
            | "png"
            | "gif"
            | "webp"
            | "avif"
            | "epub"
            | "txt"
            | "pdf"
            | "zip"
            | "cbz"
            | "srt"
            | "vtt"
            | "ass"
            | "mokuro"
            | "bmp"
            | "oga"
    )
}

fn extract(
    root: &Path,
    z: &mut ZipArchive<File>,
    entry: &str,
    book: Option<(&str,&str)>,
    budget: &mut u64,
) -> Result<String> {
    let key = entry
        .strip_prefix("media/")
        .context("Referência de mídia inválida")?;
    let ext = key.rsplit_once('.').context("Extensão ausente")?.1;
    ensure!(
        valid_extension(ext)
            && key.len() <= 250
            && !key.starts_with('.') && !key.contains("..")
            && key.chars().all(|x| x.is_alphanumeric() || "._-".contains(x) || ('\u{3099}'..='\u{309a}').contains(&x)),
        "Nome de mídia inválido"
    );
    let mut f = z.by_name(entry)?;
    ensure!(f.size() <= *budget, "Pacote excede o limite de mídia");
    *budget -= f.size();
    let tmp = root.join("media").join(format!("{}.part", Uuid::new_v4()));
    let result = (|| -> Result<String> {
        let mut output = File::create_new(&tmp)?;
        let mut h = Sha256::new();
        let mut buf = [0u8; 65536];
        let mut size = 0;
        loop {
            let n = f.read(&mut buf)?;
            if n == 0 {
                break;
            }
            size += n as u64;
            ensure!(size <= f.size(), "Tamanho inválido");
            output.write_all(&buf[..n])?;
            h.update(&buf[..n]);
        }
        ensure!(size == f.size(), "Mídia incompleta");
        drop(output);
        let hash = format!("{:x}", h.finalize());
        let path = if let Some((name,kind)) = book {
            let dir = library::managed::folder(&root.join("Biblioteca"), kind, name)?;
            library::managed::available(&dir, Path::new(key), name, &hash)?
        } else {
            root.join("media").join(format!("{hash}.{ext}"))
        };
        if !path.exists() {
            fs::rename(&tmp, &path)?;
        }
        Ok(path.to_string_lossy().into_owned())
    })();
    let _ = fs::remove_file(tmp);
    result
}

fn sql_value(v: &Value) -> Result<Sql> {
    Ok(match v {
        Value::Null => Sql::Null,
        Value::String(s) => Sql::Text(s.clone()),
        Value::Bool(b) => Sql::Integer(*b as i64),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                Sql::Integer(i)
            } else {
                Sql::Real(n.as_f64().context("Número inválido")?)
            }
        }
        _ => bail!("Campo de pacote inválido"),
    })
}
pub fn read(root: &Path, c: &mut Connection, path: &Path, from_device: bool) -> Result<Value> {
    let mut z = ZipArchive::new(File::open(path)?)?;
    let mut data: Value = {
        let input = z
            .by_name("nagi.json")
            .context("Arquivo sem manifesto Nagi")?;
        ensure!(input.size() <= 256 * 1024 * 1024, "Manifesto grande demais");
        serde_json::from_reader(input.take(256 * 1024 * 1024))?
    };
    ensure!(matches!(data["format"].as_str(),Some("nagi/1"|"nagi/2")), "Versão de pacote desconhecida");
    if from_device {
        ensure!(
            data["delta"] == true,
            "Esperado um pacote de alterações do Android"
        );
    }
    let supports_undo = data["format"]=="nagi/2";
    let delta = data["delta"] == true;
    let progress = data["progress"] == true;
    let selected:HashSet<String>=data["lanWorks"].as_array().into_iter().flatten().filter_map(|v|v.as_str().map(str::to_owned)).collect();
    let mut budget = if delta && selected.is_empty() { 512u64 << 20 } else { 64u64 << 30 };
    let mut mapped = HashMap::new();
    let mut stats = json!({"study":data["study"],"options":data["options"],"bytes":fs::metadata(path)?.len()});
    let mut update = HashSet::new();
    let mut fresh = HashSet::new();
    // Independent installations may have generated different IDs for the same sense.
    let mut cards = HashMap::<String, String>::new();
    let mut examples = HashMap::<String, String>::new();
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    for &t in TABLES {
        let Some(list) = data[t].as_array_mut() else {
            continue;
        };
        if list.is_empty() {
            continue;
        }
        if delta {
            ensure!(
                matches!(
                    t,
                    "works"
                        | "cards"
                        | "examples"
                        | "card_study"
                        | "review_context"
                        | "review_void"
                        | "reviews"
                        | "review_examples"
                        | "review_policies"
                        | "review_skills"
                        | "sessions"
                        | "session_metrics"
                        | "narration"
                        | "tags"
                        | "card_format"
                ),
                "Tabela móvel inválida"
            );
        }
        // Use actual local column names, never untrusted identifiers.
        let columns = tx
            .prepare(&format!("SELECT * FROM {t} LIMIT 0"))?
            .column_names()
            .into_iter()
            .map(str::to_owned)
            .collect::<Vec<_>>();
        let mut insert = tx.prepare(&format!(
            "INSERT INTO {t}({}) VALUES({}) ON CONFLICT DO NOTHING",
            columns.join(","),
            vec!["?"; columns.len()].join(",")
        ))?;
        let mut added = 0;
        for row in list {
            if delta && t == "narration" {
                ensure!(selected.contains(text(row,"work")) && !text(row,"path").is_empty(), "Narração fora da seleção.");
            }
            if t == "settings"
                && !["learn:deck:", "suspended:"]
                    .iter()
                    .any(|prefix| text(row, "key").starts_with(prefix))
            {
                continue;
            }
            if let Some(id) = cards.get(text(row, "card")) {
                row["card"] = json!(id);
            }
            if t=="review_void" {
                ensure!(supports_undo,"Cancelamento em pacote incompatível.");
                crate::study_actions::cancel(&tx,row)?;
                update.insert(required(row,"card")?.to_owned());
                continue;
            }
            if t=="reviews" && crate::study_actions::cancelled(&tx,required(row,"id")?)?{
                update.insert(required(row,"card")?.to_owned());
                continue;
            }
            if matches!(t,"review_examples"|"review_context"|"review_policies"|"review_skills") && crate::study_actions::cancelled(&tx,required(row,"review")?)? {continue;}
            if let Some(id) = examples.get(text(row, "example")) {
                row["example"] = json!(id);
            }
            if t == "settings" {
                if let Some(id) = text(row, "key")
                    .strip_prefix("suspended:")
                    .and_then(|id| cards.get(id))
                {
                    row["key"] = json!(format!("suspended:{id}"));
                }
            }
            if t == "cards" {
                learning::validate_deck(required(row, "deck")?)?;
            }
            for &key in files(t) {
                let entry = text(row, key).to_owned();
                if entry.is_empty() {
                    row[key] = json!("");
                    continue;
                }
                if delta {
                    ensure!(
                        (t == "examples" && matches!(key, "image" | "voice")) ||
                        (t=="narration" && key=="path") ||
                        (t=="works" && selected.contains(text(row,"id")) && matches!(key,"path"|"cover"|"subtitle")),
                        "Mídia móvel inválida"
                    );
                }
                if !mapped.contains_key(&entry) {
                    let book = if t == "works" && key == "path" {
                        Some((required(row, "title")?,required(row, "kind")?))
                    } else {
                        None
                    };
                    let local = extract(root, &mut z, &entry, book, &mut budget)?;
                    mapped.insert(entry.clone(), local);
                }
                row[key] = json!(mapped[&entry]);
            }
            let values = columns
                .iter()
                .map(|col| sql_value(&row[col]))
                .collect::<Result<Vec<_>>>()?;
            let n = insert.execute(rusqlite::params_from_iter(values))?;
            added += n;
            if t == "cards" {
                let id = required(row, "id")?;
                if n > 0 {
                    fresh.insert(id.to_owned());
                } else {
                    let target:String=tx.prepare_cached("SELECT id FROM cards WHERE id=?1 OR (sense=?2 AND deck=?3 AND term=?4 AND reading=?5 AND kind=?6) ORDER BY id=?1 DESC LIMIT 1")?.query_row(params![id,text(row,"sense"),text(row,"deck"),text(row,"term"),text(row,"reading"),text(row,"kind")],|r| r.get(0)).context("Não foi possível conciliar um cartão com o baralho de destino.")?;
                    if id != target {
                        cards.insert(id.to_owned(), target);
                    }
                }
            }
            if t == "examples" && n == 0 {
                let id = required(row, "id")?;
                let target:String=tx.prepare_cached("SELECT id FROM examples WHERE id=?1 OR (card=?2 AND work=?3 AND sentence=?4 AND target=?5 AND offset16=?6 AND pos=?7) ORDER BY id=?1 DESC LIMIT 1")?.query_row(params![id,text(row,"card"),text(row,"work"),text(row,"sentence"),text(row,"target"),row["offset16"].as_i64(),row["pos"].as_f64()],|r| r.get(0))?;
                if id != target {
                    examples.insert(id.to_owned(), target);
                }
            }
            if t == "reviews" && n > 0 {
                review::record_skill(&tx,row)?;
                if row["policy"].is_string() { review::import_schedule(&tx,row)?; }
                let id = required(row, "card")?;
                ensure!(
                    row["stamp"]
                        .as_i64()
                        .is_some_and(|v| v >= 0 && v <= stamp() + 86400000),
                    "Data da resposta inválida"
                );
                if delta {
                    ensure!(
                        !tx.prepare("SELECT 1 FROM card_trash WHERE card=?")?
                            .exists([id])?,
                        "Cartão do Android na lixeira. Restaure-o antes de receber."
                    );
                }
                if delta || !fresh.contains(id) {
                    update.insert(id.to_owned());
                }
            }
            if t == "works" && n > 0 {
                let hint = row.get("story").unwrap_or(&row["details"]["story"]);
                crate::editorial::navigation::receive(&tx, text(row, "id"), hint)?;
            }
            if t == "works" && n == 0 {
                if !text(row, "path").is_empty() {
                    tx.execute(
                        "UPDATE works SET path=?,subtitle=?,cover=? WHERE id=? AND path=''",
                        params![
                            text(row, "path"),
                            text(row, "subtitle"),
                            text(row, "cover"),
                            text(row, "id")
                        ],
                    )?;
                }
                if delta || progress {
                    tx.execute("UPDATE works SET changed=?1,position=?2,progress=?3,status=?4 WHERE id=?5 AND changed<?1",params![row["changed"].as_i64(),row["position"].as_f64(),text(row,"progress"),text(row,"status"),text(row,"id")])?;
                }
            }
        }
        stats[t] = json!(added);
    }
    for id in update {
        review::replay(&tx, &id)?;
    }
    if stats["examples"].as_u64().unwrap_or(0)>0 || stats["cards"].as_u64().unwrap_or(0)>0 ||
        stats["anki_media"].as_u64().unwrap_or(0)>0 {
        card_media::finish(tx,None)?;
    } else {tx.commit()?;}
    Ok(stats)
}
