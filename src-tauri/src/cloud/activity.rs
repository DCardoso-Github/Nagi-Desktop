//! The library travels independently of the originals. Do not serialize paths,
// subtitle text, decoded pages, or the local index of an ebook.
use super::*;

fn init(db: &Connection) -> Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS cloud_activity(work TEXT,field TEXT,digest TEXT,modified INTEGER,PRIMARY KEY(work,field)) WITHOUT ROWID;")?;
    Ok(())
}
fn state(db: &Connection, id: &str, key: &str, body: &Value, at: Option<i64>) -> Result<i64> {
    let sum = hash(&serde_json::to_vec(body)?);
    let old = db
        .prepare_cached("SELECT digest,modified FROM cloud_activity WHERE work=? AND field=?")?
        .query_row(params![id, key], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })
        .optional()?;
    let version = match (at, old) {
        (Some(time), _) => time,
        (None, Some((prev, time))) if prev == sum => return Ok(time),
        (None, Some((_, time))) => stamp().max(time + 1),
        (None, None) => {
            if body.is_null() {
                0
            } else {
                1
            }
        }
    };
    db.prepare_cached("INSERT OR REPLACE INTO cloud_activity VALUES(?,?,?,?)")?
        .execute(params![id, key, sum, version])?;
    Ok(version)
}
fn decode(v: &Value) -> Value {
    v.as_str()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(Value::Null)
}
fn fields(v: &Value, keys: &[&str]) -> Value {
    let mut out = json!({});
    for k in keys {
        if !v[k].is_null() {
            out[*k] = v[k].clone();
        }
    }
    out
}
fn details(db: &Connection, id: &str) -> Result<Value> {
    let row=rows(db,"SELECT t.units,t.total,t.unit,t.rating,t.notes,c.source,c.alias,c.metadata,i.local,i.result,i.state
        FROM works w LEFT JOIN tracking t ON w.id=t.work LEFT JOIN catalog c ON w.id=c.work LEFT JOIN identifications i ON w.id=i.work WHERE w.id=?",[id])?[0].take();
    let tracking = fields(&row, &["units", "total", "unit", "rating", "notes"]);
    let mut data = json!({});
    let story = crate::editorial::navigation::hint(db, id)?;
    if story.is_object() {
        data["story"] = story;
    }
    if tracking != json!({}) {
        data["tracking"] = tracking;
    }
    if row["metadata"].is_string() {
        data["catalog"] = fields(&row, &["source", "alias", "metadata"]);
    }
    if row["local"].is_string() {
        let local = fields(
            &decode(&row["local"]),
            &[
                "title", "kind", "author", "year", "season", "chapter", "episode", "volume",
                "origin",
            ],
        );
        let result = decode(&row["result"]);
        data["identity"] = json!({"local":local,"state":row["state"],"result":result});
    }
    let shelves = rows(
        db,
        "SELECT name FROM shelves WHERE work=? ORDER BY name",
        [id],
    )?;
    if shelves.as_array().is_some_and(|a| !a.is_empty()) {
        data["shelves"] = shelves;
    }
    if data == json!({}) {
        return Ok(Value::Null);
    }
    Ok(data.take())
}
fn marks(db: &Connection, id: &str) -> Result<Value> {
    let raw = db
        .prepare_cached("SELECT value FROM annotations WHERE work=? AND field='marks'")?
        .query_row([id], |r| r.get::<_, String>(0))
        .optional()?;
    Ok(raw
        .and_then(|v| serde_json::from_str::<Value>(&v).ok())
        .filter(Value::is_array)
        .unwrap_or(Value::Null))
}
fn install(db: &Connection, id: &str, v: &Value) -> Result<()> {
    crate::editorial::navigation::receive(db, id, &v["story"])?;
    let t = &v["tracking"];
    if t.is_object() {
        db.execute("INSERT OR REPLACE INTO tracking(work,units,total,unit,rating,notes) VALUES(?,?,?,?,?,?)",
            params![id,t["units"].as_i64(),t["total"].as_i64(),t["unit"].as_str(),t["rating"].as_i64(),t["notes"].as_str()])?;
    }
    let c = &v["catalog"];
    if c["metadata"].is_string() {
        db.execute("INSERT OR IGNORE INTO catalog(work,source,alias,metadata) VALUES(?,?,?,?) ON CONFLICT(work) DO UPDATE SET alias=excluded.alias,metadata=excluded.metadata",
            params![id,c["source"].as_str(),c["alias"].as_str(),text(c,"metadata")])?;
    }
    let i = &v["identity"];
    if i["local"].is_object() {
        db.execute("INSERT INTO identifications(work,local,result,state) VALUES(?,?,?,?) ON CONFLICT(work) DO UPDATE SET local=excluded.local,result=excluded.result,state=excluded.state",
        params![id,i["local"].to_string(),i["result"].as_object().map(|_|i["result"].to_string()),text(i,"state")])?;
    }
    if let Some(shelves) = v["shelves"].as_array() {
        for s in shelves {
            if let Some(name) = s["name"]
                .as_str()
                .filter(|s| !s.is_empty() && s.len() <= 512)
            {
                db.execute(
                    "INSERT OR IGNORE INTO shelves(work,name) VALUES(?,?)",
                    params![id, name],
                )?;
            }
        }
    }
    Ok(())
}
pub(super) fn publish(db: &Connection, mine: &mut Value) -> Result<()> {
    init(db)?;
    let mut works = rows(
        db,
        "SELECT id,title,kind,position,progress,status,changed FROM works WHERE NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||works.id) ORDER BY id",
        [],
    )?;
    for w in works.as_array_mut().unwrap() {
        let id = required(w, "id")?.to_owned();
        for (k, body) in [("details", details(db, &id)?), ("marks", marks(db, &id)?)] {
            let at = state(db, &id, k, &body, None)?;
            if at > 0 {
                w[k] = body;
                w[format!("{k}At")] = json!(at);
            }
        }
    }
    mine["works"] = works;
    mine["collectionV2"]=crate::collection_v2::publish(db)?;
    let mut keys=json!({});
    for item in rows(db,"SELECT w.id,coalesce(f.digest,s.value) digest FROM works w
            LEFT JOIN files f ON f.work=w.id LEFT JOIN settings s ON s.key='v2file:'||w.id
            WHERE NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id)",[])?.as_array().unwrap() {
        if text(item,"digest").len()==64 {keys[required(item,"id")?]=item["digest"].clone();}
    }
    mine["collectionFiles"]=keys;
    mine["sessions"]=rows(db,"SELECT s.id,s.work,s.stamp,s.seconds,s.note,s.manual,m.chars,m.pages,m.listening FROM sessions s
        LEFT JOIN session_metrics m ON m.session=s.id WHERE NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||s.work) ORDER BY s.stamp,s.id",[])?;
    Ok(())
}
pub(super) fn receive(db: &mut Connection, v: &Value) -> Result<()> {
    init(db)?;
    let tx = db.transaction()?;
    let limit = stamp() + 86_400_000;
    for w in v["works"].as_array().context("Catálogo inválido.")? {
        let id = required(w, "id")?;
        if let Some(at) = w["changed"].as_i64().filter(|n| (0..=limit).contains(n)) {
            tx.execute("UPDATE works SET title=?2,kind=?3,position=?4,progress=?5,status=?6,changed=?7 WHERE id=?1 AND changed<?7",
                params![id,required(w,"title")?,required(w,"kind")?,w["position"].as_f64().unwrap_or(0.).max(0.),text(w,"progress"),w["status"].as_str().unwrap_or("Em andamento"),at])?;
        }
        if let Some(at) = w["detailsAt"].as_i64().filter(|n| (1..=limit).contains(n))
            && w["details"].is_object()
            && at > state(&tx, id, "details", &details(&tx, id)?, None)?
        {
            install(&tx, id, &w["details"])?;
            state(&tx, id, "details", &details(&tx, id)?, Some(at))?;
        }
        if let Some(at) = w["marksAt"].as_i64().filter(|n| (1..=limit).contains(n))
            && w["marks"].is_array()
            && at > state(&tx, id, "marks", &marks(&tx, id)?, None)?
        {
            let list: Vec<_> = w["marks"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|m| m["pos"].is_number() && m["label"].is_string())
                .cloned()
                .collect();
            tx.execute(
                "INSERT OR REPLACE INTO annotations VALUES(?,'marks',?)",
                params![id, serde_json::to_string(&list)?],
            )?;
            state(&tx, id, "marks", &json!(list), Some(at))?;
        }
    }
    for s in v["sessions"].as_array().into_iter().flatten() {
        let id = required(s, "id")?;
        let Some(at) = s["stamp"].as_i64().filter(|x| (0..=limit).contains(x)) else {
            continue;
        };
        let work = required(s, "work")?;
        let seconds = s["seconds"].as_i64().unwrap_or(0).max(0);
        let n=tx.prepare_cached("INSERT INTO sessions(id,work,stamp,seconds,note,manual) SELECT ?1,?2,?3,?4,?5,?6 WHERE EXISTS(SELECT 1 FROM works WHERE id=?2)
            ON CONFLICT(id) DO UPDATE SET seconds=excluded.seconds, stamp=excluded.stamp,note=excluded.note WHERE sessions.work=excluded.work AND (excluded.stamp>sessions.stamp OR (excluded.stamp=sessions.stamp AND excluded.seconds>sessions.seconds))")?
            .execute(params![id,work,at,seconds,text(s,"note"),i64::from(s["manual"]==1)])?;
        if n > 0
            && ["chars", "pages", "listening"]
                .iter()
                .any(|k| s[k].is_number())
        {
            let metric = |key: &str| s[key].as_i64().unwrap_or(0).max(0);
            tx.prepare_cached("INSERT OR REPLACE INTO session_metrics VALUES(?,?,?,?)")?
                .execute(params![
                    id,
                    metric("chars"),
                    metric("pages"),
                    metric("listening")
                ])?;
        }
    }
    for (id,digest) in v["collectionFiles"].as_object().into_iter().flat_map(|m|m.iter()){
        if let Some(hash)=digest.as_str().filter(|s|s.len()==64 && s.bytes().all(|b|b.is_ascii_hexdigit())){
            tx.execute("INSERT OR IGNORE INTO settings(key,value) SELECT 'v2file:'||?1,?2 WHERE EXISTS(SELECT 1 FROM works WHERE id=?1)",params![id,hash])?;
        }
    }
    for op in v["collectionV2"].as_object().into_iter().flat_map(|m|m.values()) {
        if op["v"]==2 {crate::collection_v2::apply(&tx,op)?;}
    }
    tx.commit()?;
    Ok(())
}
