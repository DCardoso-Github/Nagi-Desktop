//! Import note data, never executable Anki templates. New reviews start in Nagi.
use super::*;
use rusqlite::{OptionalExtension, TransactionBehavior};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use tauri::Emitter;
use uuid::Uuid;
mod fields;
mod highlight;
mod package;
#[cfg(test)]
mod tests;
use fields::{Field, Mapping};
use package::Package;

fn standard_deck(original: &str) -> String {
    if let Some((name, sub)) = original.split_once("::") {
        let root = match name {
            "Ankidrone Essentials V9" => "Nagi · Vocabulário",
            "Nihongo Kyoushi" => "Nagi · Gramática",
            _ => return original.to_owned(),
        };
        if let Some(level @ ("N0" | "N1" | "N2" | "N3" | "N4" | "N5")) =
            sub.split_whitespace().last()
        {
            return format!("{root}::{}", if level == "N0" { "Extra" } else { level });
        }
    }
    original.to_owned()
}

/// Same mappings as the desktop preview, retaining each original subdeck.
pub fn import_deck(root: &Path, path: &Path) -> Result<Value> {
    let mut c = data::open(root)?;
    let p = default_selection(root, &mut c, path)?;
    run(root, &mut c, &p, None)
}

fn default_selection(root: &Path, c: &mut Connection, path: &Path) -> Result<Value> {
    let data = run(root, c, &json!({"op":"inspect","path":path}), None)?;
    let mut models = json!({});
    for m in data["models"].as_array().unwrap() {
        let groups = m["groups"]
            .as_array()
            .unwrap()
            .iter()
            .map(|g| g["id"].clone())
            .collect::<Vec<_>>();
        models[text(m, "id")] = json!({"groups":groups,"map":m["map"]});
    }
    Ok(json!({"op":"import","key":data["key"],"path":path,"models":models}))
}

#[derive(Default)]
struct Model {
    name: String,
    names: Vec<String>,
    groups: BTreeMap<String, usize>,
    samples: Vec<Vec<Field>>,
}
impl Model {
    // Kanken's only non-exercise is labelled by the author as an instruction
    // to delete/suspend. Exclude it from preview counts and review together.
    fn is_guide(&self, row: &rusqlite::Row<'_>) -> Result<bool> {
        Ok(self.name == "Writing Cards Japanese"
            && row
                .get_ref(5)?
                .as_str()?
                .starts_with("Information Card\x1fDelete Or Suspend After Reading\x1f"))
    }
}
struct Index {
    models: BTreeMap<String, Model>,
    decks: HashMap<String, String>,
}
const NOTES: &str = "SELECT n.id,n.mid,coalesce(nullif(c.odid,0),c.did),n.guid,n.tags,n.flds FROM cards c JOIN notes n ON n.id=c.nid ORDER BY c.id";
impl Index {
    fn load(db: &Connection) -> Result<Self> {
        let mut decks = HashMap::new();
        let mut models: BTreeMap<String, Model> = BTreeMap::new();
        let modern = db
            .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='notetypes'")?
            .exists([])?;
        if modern {
            let mut stmt=db.prepare("SELECT n.id,n.name,f.name FROM notetypes n JOIN fields f ON f.ntid=n.id ORDER BY n.id,f.ord")?;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                let m = models.entry(row.get::<_, i64>(0)?.to_string()).or_default();
                m.name = row.get(1)?;
                m.names.push(row.get(2)?);
            }
            let mut stmt = db.prepare("SELECT id,name FROM decks")?;
            let mut rows = stmt.query([])?;
            while let Some(r) = rows.next()? {
                decks.insert(
                    r.get::<_, i64>(0)?.to_string(),
                    r.get::<_, String>(1)?.replace('\x1f', "::"),
                );
            }
        } else {
            let (m, d): (String, String) =
                db.query_row("SELECT models,decks FROM col LIMIT 1", [], |r| {
                    Ok((r.get(0)?, r.get(1)?))
                })?;
            for (id, model) in serde_json::from_str::<HashMap<String, Value>>(&m)? {
                let mut f = model["flds"].as_array().context("Campos ausentes")?.clone();
                f.sort_by_key(|x| x["ord"].as_i64().unwrap_or(0));
                models.insert(
                    id,
                    Model {
                        name: text(&model, "name").into(),
                        names: f.iter().map(|x| text(x, "name").to_string()).collect(),
                        ..Default::default()
                    },
                );
            }
            for (id, d) in serde_json::from_str::<HashMap<String, Value>>(&d)? {
                decks.insert(id, text(&d, "name").into());
            }
        }
        Ok(Self { models, decks })
    }
    fn inspect(mut self, pkg: &Package) -> Result<Value> {
        let mut stmt = pkg.db.prepare(NOTES)?;
        let mut rows = stmt.query([])?;
        let mut seen = HashSet::new();
        let mut cards = 0;
        while let Some(row) = rows.next()? {
            cards += 1;
            let id = row.get::<_, i64>(0)?;
            let mid = row.get::<_, i64>(1)?.to_string();
            let did = row.get::<_, i64>(2)?.to_string();
            if !seen.insert((id, did.clone())) {
                continue;
            }
            let model = self
                .models
                .get_mut(&mid)
                .context("Modelo de nota ausente")?;
            if model.is_guide(row)? {
                cards -= 1;
                continue;
            }
            *model.groups.entry(did).or_default() += 1;
            if model.samples.len() < 3 {
                model.samples.push(fields::split(&row.get::<_, String>(5)?));
            }
        }
        let mut models = vec![];
        for (id, m) in self.models {
            if m.groups.is_empty() {
                continue;
            }
            let mapping = Mapping::guess(&m.name, &m.names);
            let mut groups=m.groups.into_iter().map(|(k,count)|json!({"id":k,"name":self.decks.get(&k).unwrap_or(&k),"count":count})).collect::<Vec<_>>();
            groups.sort_by(|a, b| text(a, "name").cmp(text(b, "name")));
            models.push(json!({"id":id,"name":m.name,"fields":m.names,"samples":m.samples,"groups":groups,"map":mapping}));
        }
        ensure!(!models.is_empty(), "Nenhuma nota com cartão neste pacote");
        models.sort_by_key(|m| m["map"]["mode"] == "skip");
        Ok(
            json!({"key":pkg.key,"format":pkg.format,"media":pkg.count(),"cards":cards,"models":models}),
        )
    }
}
fn bundled() -> Result<Value> {
    #[cfg(debug_assertions)]
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("Baralhos");
    #[cfg(not(debug_assertions))]
    let dir = std::env::current_exe()?
        .parent()
        .context("Diretório do aplicativo")?
        .join("Baralhos");
    let mut files = vec![];
    if dir.is_dir() {
        for e in std::fs::read_dir(dir)?.flatten() {
            let f = e.path();
            if f.is_file()
                && f.extension()
                    .is_some_and(|v| v.eq_ignore_ascii_case("apkg"))
            {
                files.push(f);
            }
        }
        files.sort()
    }
    Ok(json!(files))
}
pub fn run(
    root: &Path,
    c: &mut Connection,
    p: &Value,
    app: Option<&tauri::AppHandle>,
) -> Result<Value> {
    match required(p, "op")? {
        "bundled" => bundled(),
        "detail" => {
            let id = required(p, "card")?;
            let notes = rows(c, "SELECT model,fields FROM anki_notes WHERE card=?", [id])?;
            let media = rows(
                c,
                "SELECT DISTINCT m.label,m.path,m.kind FROM anki_media m JOIN anki_notes n ON n.guid=m.guid WHERE n.card=? ORDER BY m.rowid",
                [id],
            )?;
            Ok(json!({"notes":notes,"media":media}))
        }
        "preview" => {
            let map: Mapping = serde_json::from_value(p["map"].clone())?;
            let names: Vec<String> = serde_json::from_value(p["fields"].clone())?;
            let f: Vec<Field> = serde_json::from_value(p["sample"].clone())?;
            ensure!(map.valid(names.len()), "Selecione o campo do termo");
            Ok(json!(fields::convert(&names, &f, &map)))
        }
        "inspect" | "import" => {
            let path = required(p, "path")?;
            let mut pkg = Package::open(root, path)?;
            let idx = Index::load(&pkg.db)?;
            if text(p, "op") == "inspect" {
                return idx.inspect(&pkg);
            }
            ensure!(
                required(p, "key")? == pkg.key,
                "O arquivo mudou. Abra novamente a prévia."
            );
            let input = std::mem::replace(&mut pkg.db, Connection::open_in_memory()?);
            let result = install(root, c, p, app, &mut pkg, &input, idx);
            if result.is_err() {
                pkg.rollback()
            }
            result
        }
        _ => bail!("Operação de baralho desconhecida"),
    }
}
#[derive(serde::Deserialize)]
struct Selection {
    map: Mapping,
    groups: HashSet<String>,
}
fn install(
    root: &Path,
    c: &mut Connection,
    p: &Value,
    app: Option<&tauri::AppHandle>,
    pkg: &mut Package,
    input: &Connection,
    idx: Index,
) -> Result<Value> {
    let selected: HashMap<String, Selection> = serde_json::from_value(p["models"].clone())?;
    let dest = text(p, "deck").trim();
    for (id, s) in &selected {
        let m = idx.models.get(id).context("Modelo não encontrado")?;
        ensure!(
            s.map.valid(m.names.len()),
            "Confira os campos de {}",
            m.name
        );
    }
    let title = Path::new(required(p, "path")?)
        .file_stem()
        .context("Nome do arquivo")?
        .to_string_lossy();
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = stamp();
    let mut seen = HashSet::new();
    let (
        mut created,
        mut linked,
        mut duplicate,
        mut empty,
        mut bare,
        mut examples,
        mut unmarked,
        mut missing_definition,
    ) = (0, 0, 0, 0, 0, 0, 0, 0);
    let mut stmt = input.prepare(NOTES)?;
    let mut records = stmt.query([])?;
    let mut organized=HashSet::<String>::new();
    let mut existing = tx
        .prepare("SELECT term,reading,definition,kind,id,EXISTS(SELECT 1 FROM anki_notes n WHERE n.card=cards.id AND mode='writing'),deck FROM cards WHERE id NOT IN (SELECT card FROM card_trash) ORDER BY created DESC")?
        .query_map([], |r| {
            Ok((
                (
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, bool>(5)?,
                ),
                r.get::<_, String>(4)?,
            ))
        })?
        .collect::<rusqlite::Result<HashMap<_, _>>>()?;
    while let Some(r) = records.next()? {
        let mid = r.get::<_, i64>(1)?.to_string();
        let did = r.get::<_, i64>(2)?.to_string();
        let Some(sel) = selected.get(&mid) else {
            continue;
        };
        let map = &sel.map;
        let model = &idx.models[&mid];
        if map.mode == "skip"
            || !sel.groups.contains(&did)
            || model.is_guide(r)?
            || !seen.insert(r.get::<_, i64>(0)?)
        {
            continue;
        }
        if seen.len() % 100 == 1
            && let Some(app) = app
        {
            let _ = app.emit(
                "anki-progress",
                json!({"key":pkg.key,"done":seen.len(),"media":pkg.found()}),
            );
        }
        let guid = r.get::<_, String>(3)?;
        ensure!(!guid.trim().is_empty(), "Identificador ausente em uma nota");
        if tx
            .prepare_cached("SELECT 1 FROM anki_notes WHERE guid=?")?
            .exists([&guid])?
        {
            duplicate += 1;
            continue;
        }
        let original = idx.decks.get(&did).unwrap_or(&did);
        let branded;
        let deck = if dest.is_empty() {
            branded = standard_deck(original);
            branded.as_str()
        } else {
            dest
        };
        let fields = fields::split(&r.get::<_, String>(5)?);
        let Some(note) = fields::convert(&model.names, &fields, map) else {
            empty += 1;
            continue;
        };
        bare += usize::from(note.bare);
        let kind = if map.mode == "grammar" {
            "grammar"
        } else {
            "term"
        };
        let source = format!("Anki · {title}");
        let work = format!("apkg-{:x}", Sha256::digest(format!("{title}\0{original}")));
        let mut files = HashMap::new();
        let mut assets = vec![];
        let mut details = vec![];
        for (name, f) in model.names.iter().zip(&fields) {
            if !f.text.is_empty() {
                details.push((name, &f.original));
            }
            for (k, paths) in [("image", &f.images), ("audio", &f.sounds)] {
                for n in paths {
                    if let Some(path) = pkg.resolve(root, n)? {
                        files.insert(n.as_str(), path.clone());
                        assets.push((name, path, k));
                    }
                }
            }
        }
        let file = |key: &str| files.get(key).map(|v| v.as_str()).unwrap_or("");
        let word = file(&note.word);
        let identity = (
            note.term.clone(),
            note.reading.clone(),
            note.definition.clone(),
            kind.to_owned(),
            deck.to_owned(),
            map.mode == "writing",
        );
        let match_id = if note.definition.is_empty() {
            missing_definition += 1;
            None
        } else {
            existing.get(&identity)
        };
        let cid = if let Some(cid) = match_id {
            if !word.is_empty() {
                tx.prepare_cached("UPDATE cards SET word_audio=?,word_synth=0 WHERE id=? AND (word_audio='' OR word_synth=1)")?.execute(params![word,cid])?;
            }
            linked += 1;
            cid.clone()
        } else {
            let cid = Uuid::new_v4().to_string();
            let definition = if note.definition.is_empty() {
                "Sem definição no original"
            } else {
                &note.definition
            };
            tx.prepare_cached("INSERT INTO cards(id,sense,term,reading,definition,source,created,word_audio,word_synth,deck,kind) VALUES(?,?,?,?,?,?,?,?,?,?,?)")?
            .execute(params![cid,format!("anki:{guid}"),note.term,note.reading,definition,source,now+created,word,false,deck,kind])?;
            created += 1;
            existing.insert(identity, cid.clone());
            cid
        };
        organized.insert(cid.clone());
        tx.prepare_cached("INSERT INTO anki_notes(guid,card,mode,model,fields) VALUES(?,?,?,?,?)")?
            .execute(params![
                guid,
                cid,
                map.mode,
                model.name,
                serde_json::to_string(&details)?
            ])?;
        if !note.related.is_empty() {
            tx.prepare_cached(
                "INSERT INTO card_extras(card,related) VALUES (?,?)
              ON CONFLICT(card) DO UPDATE SET related=CASE
                WHEN related='' THEN excluded.related
                WHEN related=excluded.related THEN related
                ELSE related || '、' || excluded.related END",
            )?
            .execute(params![cid, note.related])?;
        }
        for (label, path, k) in assets {
            tx.prepare_cached("INSERT OR IGNORE INTO anki_media VALUES(?,?,?,?)")?
                .execute(params![guid, label, path, k])?;
        }
        let old: Option<String> = tx
            .prepare_cached("SELECT labels FROM tags WHERE card=?")?
            .query_row([&cid], |r| r.get(0))
            .optional()?;
        let mut labels = old
            .as_deref()
            .unwrap_or("")
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .collect::<Vec<_>>();
        let tags = r.get::<_, String>(4)?;
        for tag in tags.split_whitespace().chain(["Anki", &note.level]).chain(
            original
                .split([' ', ':'])
                .filter(|v| matches!(*v, "N1" | "N2" | "N3" | "N4" | "N5")),
        ) {
            if !tag.is_empty() && !labels.iter().any(|x| x == tag) {
                labels.push(tag.into())
            }
        }
        tx.prepare_cached("INSERT OR REPLACE INTO tags VALUES(?,?)")?
            .execute(params![cid, labels.join(", ")])?;
        tx.prepare_cached("INSERT OR IGNORE INTO works(id,title,kind,changed,status) VALUES(?,?,'Estudo',?,'Planejada')")?.execute(params![work,standard_deck(original),now])?;
        for ex in note.examples {
            let eid = Uuid::new_v4().to_string();
            let voice = file(&ex.voice);
            if tx
                .prepare_cached("INSERT OR IGNORE INTO examples VALUES(?,?,?,?,?,?,?,?,?,?,?)")?
                .execute(params![
                    eid,
                    cid,
                    work,
                    ex.sentence,
                    ex.target,
                    ex.offset as i64,
                    ex.group as f64,
                    file(&ex.image),
                    voice,
                    false,
                    now
                ])?
                > 0
            {
                examples += 1;
                unmarked += usize::from(ex.target.is_empty());
                tx.prepare_cached("INSERT INTO anki_context VALUES(?,?,?,?,?)")?
                    .execute(params![
                        eid,
                        ex.translation,
                        ex.prompt,
                        ex.focus,
                        ex.start as i64
                    ])?;
                event(
                    &tx,
                    "example",
                    &eid,
                    &json!({"card":cid,"work":work,"target":ex.target,"source":"anki"}),
                )?;
            }
        }
    }
    ensure!(
        !seen.is_empty(),
        "Escolha pelo menos um baralho e um modelo"
    );
    card_media::finish(tx,Some(&organized.into_iter().collect::<Vec<_>>()))?;
    Ok(
        json!({"created":created,"linked":linked,"duplicate":duplicate,"empty":empty,"examples":examples,"bare":bare,"unmarked":unmarked,"noDefinition":missing_definition,"media":pkg.found(),"missing":pkg.missing.len(),"unavailable":pkg.missing.iter().take(5).collect::<Vec<_>>() }),
    )
}
