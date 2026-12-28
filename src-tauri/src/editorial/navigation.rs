//! Portable shelf hints. File locations and import receipts stay on the original device.
use super::*;
use sha2::{Digest, Sha256};

fn decode(s: Option<String>) -> Value {
    s.and_then(|v| serde_json::from_str(&v).ok())
        .unwrap_or(Value::Null)
}
fn safe(v: &str) -> bool {
    !v.is_empty()
        && v.chars().count() <= 512
        && !v.contains(['/', '\\'])
        && !v.chars().any(char::is_control)
}

fn numbered_book(path: &str, result: &mut Value) {
    let Some((dir, file)) = path.rsplit_once(['/', '\\']) else {
        return;
    };
    let Some((n, name)) = file.strip_prefix('第').and_then(|s| s.split_once('巻')) else {
        return;
    };
    let digits: String = n
        .trim()
        .chars()
        .map(|c| match c {
            '０'..='９' => char::from(b'0' + (c as u32 - '０' as u32) as u8),
            _ => c,
        })
        .collect();
    let Ok(number) = digits.parse::<u32>() else {
        return;
    };
    if number == 0 {
        return;
    }
    let title = name
        .rsplit_once('.')
        .map_or(name, |(title, _)| title)
        .trim();
    if !safe(title) {
        return;
    }
    result["individual"] = json!(title);
    result["number"] = json!(number);
    result["axis"] = json!("volume");
    let raw = dir.rsplit(['/', '\\']).next().unwrap_or("").trim();
    let folder = raw
        .rsplit_once('[')
        .filter(|(_, tail)| tail.to_ascii_lowercase().starts_with("level ") && tail.ends_with(']'))
        .map_or(raw, |(name, _)| name.trim());
    if safe(folder) && !folder.contains(':') {
        result["directory"] = json!(format!(
            "{:x}",
            Sha256::digest(dir.replace('\\', "/").to_lowercase().as_bytes())
        ));
        result["folder"] = json!(folder);
    }
}

pub(crate) fn hint(db: &Connection, id: &str) -> Result<Value> {
    let mut q = db.prepare_cached(
        "SELECT w.kind,coalesce(nullif(o.source,''),w.path,''),d.plan,
        f.id,f.title,a.id,a.title,coalesce(i.result,c.metadata),i.local,h.value,s.value
        FROM works w LEFT JOIN media_origins o ON o.work=w.id
        LEFT JOIN library_decisions d ON d.work=w.id
        LEFT JOIN editorial_members fm ON fm.work=w.id AND fm.scope='franchise'
        LEFT JOIN editorial_groups f ON f.id=fm.group_id
        LEFT JOIN editorial_members am ON am.work=w.id AND am.scope='adaptation'
        LEFT JOIN editorial_groups a ON a.id=am.group_id
        LEFT JOIN identifications i ON i.work=w.id LEFT JOIN catalog c ON c.work=w.id
        LEFT JOIN settings h ON h.key='story:'||w.id
        LEFT JOIN settings s ON s.key='series:'||w.id WHERE w.id=?",
    )?;
    Ok(q.query_row([id], |r| {
        let kind: String = r.get(0)?;
        let source: String = r.get(1)?;
        let plan = decode(r.get(2)?);
        let meta = decode(r.get(7)?);
        let local = decode(r.get(8)?);
        let cache = decode(r.get(9)?);
        let explicit = cache.is_object();
        let mut result = if explicit { cache } else { json!({}) };
        for (name, index) in [
            ("franchiseId", 3),
            ("franchiseTitle", 4),
            ("adaptationId", 5),
            ("adaptationTitle", 6),
            ("manual", 10),
        ] {
            if let Some(v) = r.get::<_, Option<String>>(index)?.filter(|v| safe(v)) {
                result[name] = json!(v);
            }
        }
        if matches!(kind.as_str(), "Novel" | "Mangá") {
            numbered_book(&source, &mut result);
        }
        for (name, v) in [
            ("catalog", text(&meta, "key")),
            ("format", text(&meta, "format")),
            ("axis", text(&plan, "axis")),
        ] {
            if safe(v) {
                result[name] = json!(v);
            }
        }
        let number = result["number"].clone();
        let manual_number = plan["manualNumber"].as_bool() == Some(true);
        for (name, values) in [
            ("season", vec![&plan["season"], &local["season"]]),
            (
                "number",
                if manual_number {
                    vec![&plan["number"]]
                } else {
                    vec![
                        &number,
                        &plan["number"],
                        &local["volume"],
                        &local["episode"],
                        &local["chapter"],
                    ]
                },
            ),
        ] {
            if let Some(n) = values.iter().find_map(|v| v.as_u64().filter(|n| *n > 0)) {
                result[name] = json!(n);
            } else if name == "number" && manual_number {
                result.as_object_mut().unwrap().remove("number");
            }
        }
        Ok(if !explicit && result == json!({}) {
            Value::Null
        } else {
            result
        })
    })
    .optional()?
    .unwrap_or(Value::Null))
}

// Editing one relation must keep the other relation and the imported filenames.
// An empty object also signals that an old remote link has been explicitly removed.
pub(crate) fn clear_link(db: &Connection, id: &str, scope: &str) -> Result<()> {
    db.execute(
        "INSERT INTO settings(key,value) VALUES('story:'||?1,'{}')
        ON CONFLICT(key) DO UPDATE SET value=CASE
            WHEN NOT json_valid(value) THEN '{}'
            WHEN ?2='franchise' THEN json_remove(value,'$.franchiseId','$.franchiseTitle')
            ELSE json_remove(value,'$.adaptationId','$.adaptationTitle','$.manual') END",
        params![id, scope],
    )?;
    Ok(())
}

// A received hint is a display fallback only. Never install a remote group
// into the local editorial tables, where it could detach a user's own links.
pub(crate) fn receive(db: &Connection, id: &str, hint: &Value) -> Result<()> {
    if !hint.is_object() {
        return Ok(());
    }
    let mut out = json!({});
    for key in [
        "franchiseId",
        "franchiseTitle",
        "adaptationId",
        "adaptationTitle",
        "directory",
        "folder",
        "individual",
        "catalog",
        "format",
        "axis",
        "manual",
    ] {
        if safe(text(hint, key)) {
            out[key] = hint[key].clone();
        }
    }
    for key in ["number", "season"] {
        if let Some(n) = hint[key].as_u64().filter(|n| *n > 0 && *n <= 1_000_000) {
            out[key] = json!(n);
        }
    }
    if out != json!({}) || hint == &json!({}) {
        db.execute(
            "INSERT OR REPLACE INTO settings(key,value) VALUES('story:'||?,?)",
            params![id, out.to_string()],
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shares_numbered_books_and_links_without_original_paths() -> Result<()> {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let db = crate::data::open(&root)?;
        db.execute_batch("INSERT INTO works(id,title,kind,path,changed) VALUES
           ('b','ネコソギラジカル','Novel','C:/private/戯言シリーズ [Level 35]/第８巻 ネコソギラジカル（中） 赤き征裁VS．橙なる種.epub',1),
           ('other','他','Novel','',1);
           INSERT INTO editorial_groups(id,scope,title) VALUES ('family','franchise','戯言シリーズ');
           INSERT INTO editorial_members(work,scope,group_id) VALUES ('b','franchise','family');")?;
        let story = hint(&db, "b")?;
        assert_eq!(story["franchiseId"], "family");
        assert_eq!(story["folder"], "戯言シリーズ");
        assert_eq!(story["number"], 8);
        assert_eq!(
            story["individual"],
            "ネコソギラジカル（中） 赤き征裁VS．橙なる種"
        );
        assert!(!story.to_string().contains("private"));
        receive(&db, "other", &story)?;
        assert_eq!(hint(&db, "other")?, story);
        clear_link(&db, "other", "franchise")?;
        let detached = hint(&db, "other")?;
        assert!(detached["franchiseId"].is_null());
        assert_eq!(detached["individual"], story["individual"]);
        receive(&db, "other", &json!({}))?;
        assert_eq!(hint(&db, "other")?, json!({}));
        receive(
            &db,
            "b",
            &json!({"franchiseId":"stale","folder":"C:/private","number":-5}),
        )?;
        assert_eq!(hint(&db, "b")?, story);
        drop(db);
        std::fs::remove_dir_all(root)?;
        Ok(())
    }
}
