use super::*;
use rusqlite::{OptionalExtension, TransactionBehavior};
use sha2::{Digest, Sha256};
use uuid::Uuid;
fn id() -> String {
    Uuid::new_v4().to_string()
}
pub fn open(root: &Path) -> Result<Connection> {
    std::fs::create_dir_all(root.join("media"))?;
    let c = Connection::open(root.join("study.sqlite"))?;
    c.busy_timeout(std::time::Duration::from_secs(12))?;
    let version: i32 = c.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    ensure!(version <= 8, "Coleção criada por uma versão mais recente");
    c.execute_batch("PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;")?;
    let first_study_update = version == 8 && !c.table_exists(None,"card_study")?;
    if version > 0 && (version < 8 || first_study_update) {
        let label = if first_study_update { "das-revisoes" } else { "da-trilha" };
        let copy = root.join(format!("study-antes-{label}-{}-{}.sqlite", stamp(), id()));
        c.backup(
            rusqlite::MAIN_DB,
            &copy,
            None::<fn(rusqlite::backup::Progress)>,
        )?;
        ensure!(
            Connection::open(copy)?
                .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))?
                == "ok",
            "Não foi possível validar o backup."
        );
    }
    if version < 8 {
        let tx = c.unchecked_transaction()?;
        tx.execute_batch(include_str!("schema.sql"))?;
        tx.execute_batch(include_str!("library.sql"))?;
        if (1..6).contains(&version) {
            // Backfill links on notes already imported before card_extras existed.
            tx.execute_batch(
                "INSERT OR IGNORE INTO card_extras(card,related)
                SELECT n.card, group_concat(json_extract(f.value,'$[1]'),'、')
                FROM anki_notes n, json_each(n.fields) f
                WHERE lower(replace(json_extract(f.value,'$[0]'),' ','')) IN
                ('relatedexpression','relatedexpressions','関連語','関連表現')
                AND json_extract(f.value,'$[1]') <> '' GROUP BY n.card",
            )?;
        }
        if version < 2 {
            library::migrate(&tx)?;
        } else if version < 3 {
            tx.execute("UPDATE jobs SET state='queued',revision=revision+1 WHERE state='done' AND work IN (SELECT id FROM works WHERE kind='Mangá' OR (kind='Novel' AND id IN (SELECT work FROM narration)))",[])?;
        }
        learning::migrate(&tx)?;
        tx.commit()?;
    }
    // Additive schema, also usable with previous desktop releases.
    c.execute_batch(
        "CREATE INDEX IF NOT EXISTS reviews_by_time ON reviews(stamp,id);
      CREATE TABLE IF NOT EXISTS review_policies(
      review TEXT PRIMARY KEY REFERENCES reviews(id) ON DELETE CASCADE, policy TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS review_skills(
      review TEXT PRIMARY KEY REFERENCES reviews(id) ON DELETE CASCADE,
      skill TEXT NOT NULL CHECK(skill IN ('reading','meaning','grammar','listening')));
      CREATE TABLE IF NOT EXISTS session_metrics(
      session TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
      chars INTEGER NOT NULL, pages INTEGER NOT NULL, listening INTEGER NOT NULL);",
    )?;
    c.execute_batch(recycle::SCHEMA)?;
    c.execute_batch(reader::SCHEMA)?;
    c.execute_batch(capture::SCHEMA)?;
    c.execute_batch(editorial::SCHEMA)?;
    c.execute_batch("CREATE TABLE IF NOT EXISTS example_sort(
        card TEXT PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,active TEXT NOT NULL,previous TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS voice_variants(
        example TEXT PRIMARY KEY REFERENCES examples(id) ON DELETE CASCADE,
        original TEXT NOT NULL, enhanced TEXT NOT NULL)")?;
    c.execute_batch("CREATE TABLE IF NOT EXISTS library_decisions(
        work TEXT PRIMARY KEY REFERENCES works(id) ON DELETE CASCADE,
        plan TEXT NOT NULL, batch TEXT, external INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS library_batch ON library_decisions(batch);
    CREATE TABLE IF NOT EXISTS import_drafts(
        batch TEXT PRIMARY KEY, payload TEXT NOT NULL, saved INTEGER NOT NULL
    );")?;
    c.execute_batch("CREATE TABLE IF NOT EXISTS card_format(
        card TEXT PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
        definition TEXT NOT NULL DEFAULT '',memo TEXT NOT NULL DEFAULT '');
        CREATE TABLE IF NOT EXISTS generated_voice(
        example TEXT PRIMARY KEY REFERENCES examples(id) ON DELETE CASCADE, speaker INTEGER NOT NULL);
        CREATE TRIGGER IF NOT EXISTS clear_generated_voice AFTER UPDATE OF sentence ON examples
        WHEN NEW.sentence<>OLD.sentence AND NEW.synth=1 AND EXISTS(SELECT 1 FROM generated_voice WHERE example=NEW.id)
        BEGIN
          UPDATE examples SET voice='',synth=0 WHERE id=NEW.id;
          DELETE FROM generated_voice WHERE example=NEW.id;
        END;")?;
    collection_v2::activate(&c, root, version==8)?;
    study_actions::init(&c)?;
    Ok(c)
}
pub(crate) fn dashboard_works(c: &Connection) -> Result<Value> {
    rows(c,"SELECT w.*,EXISTS(SELECT 1 FROM narration WHERE work=w.id) narrated,added.stamp added,COALESCE(CASE WHEN i.state='manual' THEN i.result END,a.metadata,i.result) metadata,CASE WHEN json_valid(i.result) THEN json_extract(i.result,'$.key') END identityKey,i.local identity,i.state identification,i.suggestions,i.cover autoCover,g.book linkedBook,g.listening linkedAudio,json_array_length(g.chapters) chapterCount,g.warning chapterWarning,b.units,b.total,b.unit,b.rating,b.notes,s.name series,coalesce(nullif(json_extract(ld.plan,'$.edition'),''),e.name) edition,CASE WHEN length(json_extract(ld.plan,'$.edition'))>0 THEN 'manual:'||json_extract(ld.plan,'$.edition') ELSE e.id END editionId,ag.id adaptationId,ag.title adaptationTitle,fg.id franchiseId,fg.title franchiseTitle,p.number part,ld.plan partPlan,ld.batch importBatch,ld.external external,mo.source originalPath,lf.online fileOnline,lf.digest fileRevision,lj.state processingState,(SELECT group_concat(name, char(10)) FROM shelves WHERE work=w.id) shelves FROM works w LEFT JOIN editorial_members am ON am.work=w.id AND am.scope='adaptation' LEFT JOIN editorial_groups ag ON ag.id=am.group_id LEFT JOIN editorial_members fm ON fm.work=w.id AND fm.scope='franchise' LEFT JOIN editorial_groups fg ON fg.id=fm.group_id LEFT JOIN library_decisions ld ON ld.work=w.id LEFT JOIN media_origins mo ON mo.work=w.id LEFT JOIN files lf ON lf.work=w.id LEFT JOIN jobs lj ON lj.work=w.id LEFT JOIN (SELECT object,min(stamp) stamp FROM changes WHERE kind='work' GROUP BY object) added ON added.object=w.id LEFT JOIN parts p ON p.work=w.id LEFT JOIN editions e ON p.edition=e.id LEFT JOIN series s ON e.series=s.id LEFT JOIN chapter_sets g ON g.book=w.id OR g.listening=w.id LEFT JOIN catalog a ON a.work=w.id LEFT JOIN identifications i ON i.work=COALESCE(g.book,w.id) LEFT JOIN tracking b ON b.work=w.id WHERE w.kind<>'Estudo' AND NOT (w.path='' AND w.id IN ('demo','yuugure','ame','neko','matsuri')) AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id) ORDER BY changed DESC",[])
}

fn dashboard_settings(c: &Connection) -> Result<Value> {
    rows(c,"SELECT * FROM settings WHERE key NOT LIKE 'suspended:%' AND key NOT LIKE 'trash:%' AND key <> 'exam-log' AND (key NOT LIKE 'learn:%' OR key='learn:weekly' OR key LIKE 'learn:deck:%' OR key LIKE 'learn:web:%')",[])
}

// Mirror reviewQueue.eligible without sending card text or Instant scores to Home.
pub(super) fn home_counts(c: &Connection, instant: &Value, now: i64) -> Result<(u64, u64)> {
    let threshold = instant["retention"].as_f64().unwrap_or(0.9);
    let cooldown = instant["cooldown"].as_i64().unwrap_or(30) * 60_000;
    let mut stmt = c.prepare(
        "SELECT id, reps, due, last_review, deck FROM cards
         WHERE id NOT IN (SELECT card FROM card_trash)
         AND NOT EXISTS (SELECT 1 FROM settings WHERE key='suspended:'||cards.id) AND NOT EXISTS(SELECT 1 FROM card_study WHERE card=cards.id AND deferred>?1)"
    )?;
    let mut cursor = stmt.query([now])?;
    let (mut due, mut fresh) = (0, 0);
    while let Some(row) = cursor.next()? {
        let key = row.get_ref(0)?.as_str()?;
        let eligible = match instant["scores"].get(key).and_then(Value::as_f64) {
            Some(score) => {
                let mut target = threshold;
                if let Some(overrides) = instant["targets"].as_object() {
                    let mut deck = row.get_ref(4)?.as_str()?;
                    while !deck.is_empty() {
                        if let Some(n) = overrides.get(deck).and_then(Value::as_u64).filter(|n| (75..=98).contains(n)) {
                            target = n as f64 / 100.;
                            break;
                        }
                        deck = deck.rsplit_once("::").map_or("", |(parent, _)| parent);
                    }
                }
                score <= target && row.get::<_, i64>(3)? <= now - cooldown
            }
            None => row.get::<_, i64>(2)? <= now,
        };
        if eligible {
            if row.get::<_, i64>(1)? > 0 { due += 1 } else { fresh += 1 }
        }
    }
    Ok((due, fresh))
}

#[cfg(test)]
pub fn home_summary(c: &Connection) -> Result<Value> {
    home_with_targets(c, &Value::Null)
}

pub fn home_with_targets(c: &Connection, targets: &Value) -> Result<Value> {
    dashboard(c, targets, false)
}

// The first paint does not need a replay of the collection's review history.
// A pending count is never used to select cards or shown as an empty queue.
pub fn dashboard(c: &Connection, targets: &Value, progressive: bool) -> Result<Value> {
    let tx = c.unchecked_transaction()?;
    let (due, fresh, pending) =
        if progressive {
            tx.query_row(
            "SELECT count(*) FILTER (WHERE reps=0 AND due<=?1), count(*) FILTER (WHERE reps>0)>0
             FROM cards WHERE id NOT IN (SELECT card FROM card_trash)
             AND NOT EXISTS(SELECT 1 FROM settings WHERE key='suspended:'||cards.id)
             AND NOT EXISTS(SELECT 1 FROM card_study WHERE card=cards.id AND deferred>?1)",
            [stamp()], |r| Ok((0, r.get::<_,i64>(0)? as u64, r.get::<_,bool>(1)?)))?
        } else {
            let (due, fresh) = queue_counts(&tx, targets)?;
            (due, fresh, false)
        };
    // One real timestamp per local day. JS uses the same local calendar as the
    // desktop and keeps its interval union for overlapping immersion sessions.
    let answers = rows(
        &tx,
        "SELECT min(stamp) stamp,count(*) total FROM reviews
         WHERE card NOT IN (SELECT card FROM card_trash)
         GROUP BY date(stamp / 1000.0, 'unixepoch', 'localtime')",
        [],
    )?;
    let sessions = rows(
        &tx,
        "SELECT s.*,w.kind,w.title,m.chars,m.pages,m.listening FROM sessions s JOIN works w ON w.id=s.work LEFT JOIN session_metrics m ON m.session=s.id ORDER BY s.stamp DESC",
        [],
    )?;
    let drafts: i64 = tx.query_row("SELECT count(*) FROM import_drafts", [], |r| r.get(0))?;
    let summary = json!({
        "works":dashboard_works(&tx)?, "settings":dashboard_settings(&tx)?,
        "libraryRevision":editorial::revision(&tx)?,
        "sessions":sessions, "answers":answers, "due":due, "fresh":fresh, "pending":pending, "drafts":drafts,
    });
    tx.commit()?;
    Ok(summary)
}

fn queue_counts(c: &Connection, targets: &Value) -> Result<(u64, u64)> {
    let mut instant = review::queue(c);
    if instant.is_object() && targets.as_object().is_some_and(|v| !v.is_empty()) {
        instant["targets"] = targets.clone();
    }
    home_counts(c, &instant, stamp())
}

pub fn dashboard_counts(c: &Connection, targets: &Value) -> Result<Value> {
    let tx = c.unchecked_transaction()?;
    let (due, fresh) = queue_counts(&tx, targets)?;
    tx.commit()?;
    Ok(json!({"due":due, "fresh":fresh}))
}

pub fn snapshot(c: &Connection, d: &Connection) -> Result<Value> {
    collection(c, d, false)
}

pub fn collection(c: &Connection, d: &Connection, browser: bool) -> Result<Value> {
    let tx = c.unchecked_transaction()?;
    let mut cards = rows(
        c,
        "SELECT c.*,NULL AS level,EXISTS(SELECT 1 FROM settings WHERE key='suspended:'||c.id) suspended,(SELECT usage FROM learning_cards WHERE card=c.id LIMIT 1) usage,coalesce(t.labels,'') labels,x.related,x.memo,
          s.override_level AS overrideLevel,s.flag,s.favorite,s.deferred,
          (SELECT active FROM example_sort WHERE card=c.id) exampleOrder,
          (SELECT previous FROM example_sort WHERE card=c.id) previousOrder,
          fmt.definition AS definitionRich,fmt.memo AS memoRich,(SELECT mode FROM anki_notes WHERE card=c.id LIMIT 1) anki
         FROM cards c LEFT JOIN tags t ON t.card=c.id LEFT JOIN card_extras x ON x.card=c.id LEFT JOIN card_format fmt ON fmt.card=c.id LEFT JOIN card_study s ON s.card=c.id WHERE c.id NOT IN (SELECT card FROM card_trash) ORDER BY created DESC",
        [],
    )?;
    // Hold one dictionary read snapshot instead of opening up to two transactions per card.
    let lexicon = d.unchecked_transaction()?;
    if d.prepare("SELECT 1 FROM levels LIMIT 1")?.exists([])? {
        let mut lookup=d.prepare("SELECT level FROM levels WHERE term=? AND (reading=? OR reading='') ORDER BY reading DESC LIMIT 1")?;
        for card in cards.as_array_mut().unwrap() {
            card["level"] = json!(
                lookup
                    .query_row(params![text(card, "term"), text(card, "reading")], |r| {
                        r.get::<_, String>(0)
                    })
                    .optional()?
            );
        }
    }
    super::level::enrich(d, cards.as_array_mut().unwrap())?;
    lexicon.commit()?;
    study_actions::enrich(cards.as_array_mut().unwrap());
    let mut snapshot = json!({
    "drafts":c.query_row("SELECT count(*) FROM import_drafts", [], |r|r.get::<_,i64>(0))?,
    "sources":rows(c,"SELECT * FROM works WHERE kind='Estudo'",[])?,
    "trash":rows(c,"SELECT id,title,kind FROM works WHERE NOT (path='' AND id IN ('demo','yuugure','ame','neko','matsuri')) AND EXISTS(SELECT 1 FROM settings WHERE key='trash:'||works.id) ORDER BY title",[])?,
    "works":dashboard_works(c)?,
    "libraryRevision":editorial::revision(c)?,
    "captures":rows(c,"SELECT object example, json_extract(payload,'$.session') session FROM changes WHERE kind='example' AND json_extract(payload,'$.session') IS NOT NULL ORDER BY stamp DESC LIMIT 300",[])?,
    "sessions":rows(c,"SELECT s.*,w.kind,w.title,m.chars,m.pages,min(m.listening,s.seconds) listening FROM sessions s JOIN works w ON w.id=s.work LEFT JOIN session_metrics m ON m.session=s.id ORDER BY s.stamp DESC",[])?,
    "packages":dict::list(d)?,
    "removedPackages":rows(d,"SELECT title FROM removed_packages ORDER BY title",[])?,
    "imports":rows(d,"SELECT * FROM import_log ORDER BY stamp DESC",[])?,
    "levels":rows(d,"SELECT level,count(*) total FROM levels GROUP BY level",[])?,
    "settings":dashboard_settings(c)?
    });
    // Move the large arrays into the response. json! would clone every object.
    snapshot["cards"] = cards;
    snapshot["examples"] = rows(c,"SELECT e.*,EXISTS(SELECT 1 FROM capture_receipts WHERE example=e.id AND origin IS NOT NULL) has_clip,
        EXISTS(SELECT 1 FROM voice_variants WHERE example=e.id AND enhanced=e.voice) voice_enhanced,
        (SELECT speaker FROM generated_voice WHERE example=e.id AND e.synth=1) tts,a.translation,a.prompt,a.focus,a.start FROM examples e LEFT JOIN anki_context a ON a.example=e.id WHERE e.card NOT IN (SELECT card FROM card_trash) ORDER BY coalesce((SELECT j.key FROM example_sort s,json_each(nullif(s.active,'')) j WHERE s.card=e.card AND j.value=e.id LIMIT 1),2147483647),e.created,e.rowid",[])?;
    if browser {
        // The search filters need seven local days and the daily quota needs today.
        // An extra day covers timezone and DST changes. History views read the original rows.
        const WINDOW: i64 = 8 * 86_400_000;
        snapshot["reviews"] = rows(
            c,
            "SELECT card,stamp,grade FROM reviews
            WHERE stamp>=? AND card NOT IN (SELECT card FROM card_trash) ORDER BY stamp DESC,id DESC",
            [stamp() - WINDOW],
        )?;
        snapshot["partialHistory"] = json!(true);
        snapshot["queuePending"] = json!(c.prepare("SELECT 1 FROM reviews LIMIT 1")?.exists([])?);
    } else {
        snapshot["reviews"] = rows(
            c,
            "SELECT r.*,e.example,s.skill,m.payload AS reviewMeta FROM reviews r LEFT JOIN review_context m ON m.review=r.id LEFT JOIN review_examples e ON r.id=e.review LEFT JOIN review_skills s ON s.review=r.id WHERE r.card NOT IN (SELECT card FROM card_trash) ORDER BY r.stamp DESC,r.id DESC",
            [],
        )?;
        snapshot["instant"] = review::queue(c);
    }
    tx.commit()?;
    Ok(snapshot)
}
// Only the history tab, diagnostics and analytics need past answers. Let SQLite
// encode them in one pass, avoiding a second tree of JSON objects in Rust.
// The string payload preserves reviewMeta as a string, just like snapshot().
pub fn browser_history(c: &Connection, p: &Value) -> Result<String> {
    let filter = match p.get("ids") {
        None => "",
        Some(Value::Array(ids)) if ids.iter().all(Value::is_string) => {
            " AND r.card IN (SELECT value FROM json_each(?1))"
        }
        _ => bail!("Seleção inválida."),
    };
    // Statistics sort by timestamp and ID in analyze(). Skip presentation
    // fields and their joins. Keep all previous answers and the exact context
    // for retention, calibration and the simulation's historical comparison.
    let sql = if p["statistics"] == true {
        format!(
            "SELECT json_group_array(json_array(
                r.id,r.card,r.stamp,r.grade,r.duration,r.due,r.stability,m.payload))
             FROM reviews r LEFT JOIN review_context m ON m.review=r.id
             WHERE r.card NOT IN (SELECT card FROM card_trash){filter}"
        )
    } else {
        format!(
            "SELECT json_group_array(json_object(
            'id',id,'card',card,'stamp',stamp,'grade',grade,'duration',duration,
            'interval',interval,'due',due,'stability',stability,'difficulty',difficulty,
            'fast',fast,'example',example,'skill',skill,'reviewMeta',reviewMeta))
            FROM (SELECT r.*,e.example,s.skill,m.payload AS reviewMeta FROM reviews r
                LEFT JOIN review_context m ON m.review=r.id
                LEFT JOIN review_examples e ON r.id=e.review
                LEFT JOIN review_skills s ON s.review=r.id
                WHERE r.card NOT IN (SELECT card FROM card_trash){filter} ORDER BY r.stamp DESC,r.id DESC)"
        )
    };
    let mut stmt = c.prepare(&sql)?;
    let encoded: String = if filter.is_empty() {
        stmt.query_row([], |r| r.get(0))?
    } else {
        stmt.query_row([p["ids"].to_string()], |r| r.get(0))?
    };
    Ok(encoded)
}

pub fn add_work(conn: &mut Connection, p: &Value) -> Result<Value> {
    let title = required(p, "title")?.trim();
    let kind = required(p, "kind")?;
    let path = text(p, "path");
    let sub = text(p, "subtitle");
    if !path.is_empty() {
        media::verify_file(
            path,
            &[
                "mkv", "mp4", "webm", "epub", "txt", "cbz", "zip", "jpg", "jpeg", "png", "webp",
                "pdf", "mp3", "flac", "aac", "wav", "m4a", "m4b", "ogg", "opus",
            ],
        )?;
    }
    if !sub.is_empty() {
        media::verify_file(sub, &["srt", "vtt", "ass"])?;
    }
    if !path.is_empty() {
        return library::manual(conn, p);
    }
    let key = id();
    let now = stamp();
    let tx = conn.transaction()?;
    let status = p["status"].as_str().unwrap_or("Em andamento");
    tx.execute("INSERT INTO works(id,title,kind,path,subtitle,progress,status,changed) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",params![key,title,kind,path,sub,text(p,"progress"),status,now])?;
    event(
        &tx,
        "work",
        &key,
        &json!({"title":title,"kind":kind,"progress":p["progress"],"status":status}),
    )?;
    tx.commit()?;
    Ok(json!(key))
}
pub fn work(c: &Connection, key: &str) -> Result<(String, String, String)> {
    Ok(c.query_row(
        "SELECT path,kind,subtitle FROM works WHERE id=?",
        [key],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?)
}
// Editing a past record must never change the work's progress, shelves or
// last-opened timestamp. Compare all editable fields before updating.
pub fn correct_session(conn: &mut Connection, p: &Value) -> Result<Value> {
    let sid = required(p, "id")?;
    let key = required(p, "work")?;
    let when = p["stamp"].as_i64().context("Informe a data da sessão.")?;
    ensure!((0..=253402300799999).contains(&when), "Data inválida.");
    let seconds = |v: &Value| -> Result<Option<i64>> {
        if v.is_null() { return Ok(None); }
        let n = v.as_i64().context("Informe os segundos inteiros.")?;
        ensure!((0..=86400).contains(&n), "Duração inválida.");
        Ok(Some(n))
    };
    let secs = seconds(&p["seconds"])?;
    let note = p["note"].as_str().context("Observação inválida.")?;
    let old = &p["before"];
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let changed = tx.execute(
        "UPDATE sessions SET stamp=?1,seconds=?2,note=?3
         WHERE id=?4 AND work=?5 AND stamp=?6 AND seconds IS ?7 AND note=?8
         AND (manual=1 OR ?2 IS NOT NULL)",
        params![when, secs, note, sid, key,
            old["stamp"].as_i64().context("Data original ausente.")?,
            seconds(&old["seconds"])?, old["note"].as_str().context("Observação original ausente.")?],
    )?;
    ensure!(changed == 1, "O registro mudou ou não existe mais. Atualize o histórico e tente novamente.");
    // Keep measured metrics intact. The snapshot caps displayed listening at
    // the edited duration, even after a second correction.
    event(&tx, "session", sid, p)?;
    tx.commit()?;
    Ok(json!(sid))
}

#[cfg(test)]
#[test]
fn correcting_history_preserves_work_and_rejects_stale_edits() -> Result<()> {
    let mut c = Connection::open_in_memory()?;
    c.execute_batch(include_str!("schema.sql"))?;
    c.execute("INSERT INTO works(id,title,kind,changed,position) VALUES('w','本','Novel',42,18)", [])?;
    c.execute("INSERT INTO sessions VALUES('s','w',100,61,'a',0)", [])?;
    let req = json!({"work":"w","id":"s","before":{"stamp":100,"seconds":61,"note":"a"},
        "stamp": 150, "seconds": 47, "note":"b"});
    let mut invalid = req.clone();
    invalid["seconds"] = json!(86401);
    assert!(correct_session(&mut c, &invalid).is_err());
    correct_session(&mut c, &req)?;
    assert!(correct_session(&mut c, &req).is_err());
    let result: i64 = c.query_row(
        "SELECT count(*) FROM sessions s JOIN works w ON w.id=s.work
         WHERE s.stamp=150 AND s.seconds=47 AND s.note='b' AND s.manual=0
         AND w.changed=42 AND w.position=18 AND w.title='本'", [], |r| r.get(0))?;
    assert_eq!(result, 1);
    Ok(())
}

pub fn session(conn: &mut Connection, p: &Value) -> Result<Value> {
    let key = required(p, "work")?;
    let secs = p["seconds"].as_i64();
    let now = stamp();
    ensure!(
        secs.is_none_or(|s| (0..=86400).contains(&s)),
        "Duração inválida"
    );
    let sid = p["id"]
        .as_str()
        .filter(|x| !x.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(id);
    let tx = conn.transaction()?;
    if p["evidence"].is_object() && text(&p["evidence"],"gen")!=collection_v2::generation(&tx,key)? {
        return Ok(json!({"ignored":true}));
    }
    if p.get("readerSequence").is_some() && !reader::advance(&tx, p)? {
        return Ok(json!({"ignored":true}));
    }
    let changed=tx.execute("UPDATE works SET changed=?,position=COALESCE(?,position),progress=COALESCE(?,progress),status=COALESCE(?,status),title=COALESCE(?,title) WHERE id=?",params![now,p["position"].as_f64(),p["progress"].as_str(),p["status"].as_str(),p["title"].as_str(),key])?;
    ensure!(changed == 1, "Obra não encontrada");
    if p["units"].is_number() {
        let units = p["units"]
            .as_i64()
            .context("Informe uma quantidade inteira")?;
        let total = p["total"].as_i64().unwrap_or(0);
        let rating = p["rating"].as_i64().unwrap_or(0);
        ensure!(
            units >= 0
                && total >= 0
                && (total == 0 || units <= total)
                && (0..=10).contains(&rating),
            "Confira o progresso, o total e a nota."
        );
        tx.execute(
            "INSERT OR REPLACE INTO tracking VALUES(?,?,?,?,?,?)",
            params![key, units, total, text(p, "unit"), rating, text(p, "notes")],
        )?;
    }
    let manual = p["manual"].as_bool().unwrap_or(false);
    if secs.is_some_and(|s| s > 0) || manual {
        let affected=tx.execute("INSERT INTO sessions VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET seconds=excluded.seconds,note=excluded.note WHERE sessions.work=excluded.work",params![sid,key,p["stamp"].as_i64().unwrap_or(now),secs,text(p,"note"),manual])?;
        ensure!(affected == 1, "A sessão pertence a outra obra.");
        if !manual && p["chars"].is_number() {
            let metric = |name: &str| p[name].as_i64().unwrap_or(0).clamp(0, 100_000_000);
            tx.execute("INSERT INTO session_metrics VALUES(?,?,?,?) ON CONFLICT(session) DO UPDATE SET chars=excluded.chars,pages=excluded.pages,listening=excluded.listening",
            params![sid,metric("chars"),metric("pages"),metric("listening").min(secs.unwrap_or(0))])?;
        }
    }
    if manual && p["generation"].is_string() {
        let generation=collection_v2::generation(&tx,key)?;
        ensure!(text(p,"generation")==generation,"O progresso mudou. Reabra a obra.");
        collection_v2::apply(&tx,&json!({"id":format!("manual-{sid}"),"kind":"personal","v":2,
            "work":key,"session":sid,"at":now,"gen":generation,"status":p["status"],
            "resume":{"position":p["position"],"progress":p["progress"]},
            "data":{"notes":p["notes"],"score":p["rating"]}}))?;
    }
    if p["evidence"].is_object() && (secs.unwrap_or(0)>0 || p["evidence"]["resume"]["playback"].is_object()) {
        ensure!(p["evidence"]["session"]==sid && p["evidence"]["work"]==key,"Sessão incompatível.");
        collection_v2::apply(&tx,&p["evidence"])?;
        event(&tx,"session",&sid,&json!({"work":key,"seconds":secs}))?;
    } else {
        event(&tx, "session", &sid, p)?;
    }
    tx.commit()?;
    Ok(json!(sid))
}
// Audition the same track, timing and speech filter as the eventual capture.
// No path supplied by the UI is used and Stage discards the temporary media.
pub fn example_audio(root: &Path, c: &Connection, p: &Value) -> Result<Value> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let (_stage,file) = original_clip(root,c,p)?;
    let mime = if file.ends_with(".m4a") { "audio/mp4" } else { "audio/wav" };
    let bytes = std::fs::read(file)?;
    Ok(json!(format!("data:{mime};base64,{}", STANDARD.encode(bytes))))
}

fn original_clip(root:&Path,c:&Connection,p:&Value) -> Result<(capture::Stage,String)> {
    capture::Request::parse(p)?;
    let id = required(p,"work")?;
    let (path,kind,_) = work(c,id)?;
    capture::check_source(c,p,&path)?;
    let (source,start,end,exact) = match kind.as_str() {
        "Novel" => (study::attachment(c,id)?.context("Narração indisponível.")?,
            &p["audioStart"], &p["end"], false),
        "Vídeo" | "Escuta" => (path, &p["clip"]["start"], &p["clip"]["end"], true),
        _ => bail!("Este exemplo não possui gravação."),
    };
    let start = start.as_f64().context("Início inválido.")?;
    let end = end.as_f64().context("Fim inválido.")?;
    ensure!(start>=0. && end>start && end-start<=120., "Confira os tempos da frase.");
    let input = media::verify_file(&source,
        &["mp4","mkv","webm","mp3","flac","aac","wav","m4a","m4b","ogg","opus"])?;
    let stage = capture::Stage::new(root)?;
    std::fs::create_dir(stage.root().join("media"))?;
    let file = speech::extract_with_voice(stage.root(),&input,start,end,
        p["audio"].as_u64().unwrap_or(0),exact,p["enhanceVoice"]==true)?;
    Ok((stage,file))
}

// The user confirmed a specific excerpt. Recheck both the card and edition
// after extraction, since a sync may have supplied a recording in the meantime.
pub fn recover_audio(root:&Path,c:&mut Connection,p:&Value) -> Result<Value> {
    let id=required(p,"card")?;
    let ex=required(p,"example")?;
    let source=required(p,"work")?;
    let sentence=required(p,"sentence")?;
    let (path,kind,_)=work(c,source)?;
    let attachment=if kind=="Novel" {study::attachment(c,source)?} else {None};
    drop(cloud::check_remote_voice(root,ex)?);
    let (_stage,file)=original_clip(root,c,p)?;
    let _cloud=cloud::check_remote_voice(root,ex)?;
    let tx=c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    capture::check_source(&tx,p,&path)?;
    if kind=="Novel" {
        ensure!(attachment==study::attachment(&tx,source)?, "A narração foi alterada.");
    }
    let n=tx.execute("UPDATE examples SET voice=?,synth=0
        WHERE id=? AND card=? AND work=? AND sentence=? AND voice=''
        AND card NOT IN (SELECT card FROM card_trash)",params![file,ex,id,source,sentence])?;
    ensure!(n==1,"A frase mudou ou já tem uma gravação. Atualize a lista.");
    tx.execute("DELETE FROM generated_voice WHERE example=?",[ex])?;
    card_media::finish(tx,Some(&[id.to_owned()]))?;
    Ok(json!(true))
}
pub fn capture(root: &Path, c: &mut Connection, p: &Value) -> Result<Value> {
    let request = capture::Request::parse(p)?;
    if let Some(result) = request.replay(c)? { return Ok(result); }
    let term = required(p, "term")?.trim();
    let reading = required(p, "reading")?.trim();
    let sentence = required(p, "sentence")?;
    let target = required(p, "target")?;
    let offset = p["offset16"].as_u64().unwrap_or(0);
    ensure!(
        offset <= sentence.len() as u64
            && sentence
                .encode_utf16()
                .skip(offset as usize)
                .take(target.encode_utf16().count())
                .eq(target.encode_utf16()),
        "O termo destacado não está nessa posição da frase."
    );
    let definition = required(p, "definition")?.trim();
    let source = text(p, "source");
    let workid = required(p, "work")?;
    let kind = text(p, "kind");
    let (path, media_kind, _) = work(c, workid)?;
    capture::check_source(c, p, &path)?;
    let deck = text(p, "deck");
    let legacy = json!([term, reading, kind, text(p, "ref"), definition]);
    let legacy_sense = format!("{:x}", Sha256::digest(legacy.to_string()));
    let identity = json!([deck, legacy]);
    let mut sense = format!("{:x}", Sha256::digest(identity.to_string()));
    let existing = text(p, "card");
    // The original sense key is immutable. After replacing the definition it
    // can rank equivalent matches but no longer identifies the current text.
    let old: Option<(String, String, bool)> = c
        .query_row(
            "SELECT id,word_audio,word_synth FROM cards WHERE id NOT IN (SELECT card FROM card_trash)
             AND deck=?3 AND ((?1<>'' AND id=?1) OR (?1='' AND term=?5 AND reading=?6 AND kind=?7
             AND definition=?8 AND source=?9)) ORDER BY sense IN (?2,?4) DESC,created,id LIMIT 1",
            params![existing, sense,deck,legacy_sense,term,reading,kind,definition,source],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    ensure!(
        existing.is_empty() || old.is_some(),
        "Cartão de destino não encontrado"
    );
    // A card can have moved to another deck since its identity was created.
    if old.is_none()
        && c.prepare("SELECT 1 FROM cards WHERE sense=?")?
            .exists([&sense])?
    {
        sense = format!("{}:{}", sense, uuid::Uuid::new_v4());
    }
    let previous = old
        .as_ref()
        .filter(|v| !v.2)
        .map(|x| x.1.as_str())
        .unwrap_or("");
    let pos = p["pos"].as_f64().unwrap_or(0.);
    if !existing.is_empty() {
        ensure!(
            c.prepare("SELECT 1 FROM cards WHERE id=? AND term=? AND reading=? AND kind=?")?
                .exists(params![existing, term, reading, kind])?,
            "Selecione um cartão do mesmo termo e leitura."
        );
    }
    if let Some((card, _, _)) = &old {
        if let Some(example) = c.query_row(
            "SELECT id FROM examples WHERE card=? AND work=? AND sentence=? AND target=? AND offset16=? AND pos=?",
            params![card,workid,sentence,target,offset as i64,pos], |r| r.get::<_,String>(0)).optional()? {
            return Ok(json!({"card":card,"example":example,"duplicate":true}));
        }
    }
    let mut payload = p.clone();
    let voice = text(p, "voice");
    let lazy = media_kind == "Estudo" && p["lazy"] == true;
    if !lazy
        && text(p, "wordFile").is_empty()
        && (previous.is_empty() || old.as_ref().is_some_and(|x| x.2) || !voice.is_empty())
    {
        let found = pronunciation::resolve(root, c, term, reading, voice);
        if !voice.is_empty() {
            payload["wordFile"] = json!(
                found?.context("A gravação escolhida não está disponível. Escolha outra voz.")?
            );
        } else if let Ok(Some(file)) = found {
            payload["wordFile"] = json!(file);
        }
    }
    let audio_source = if media_kind == "Novel" && p["audioStart"].is_number() {
        study::attachment(c, workid)?
    } else {
        None
    };
    if audio_source.is_some() {
        payload["pos"] = p["audioStart"].clone();
    }
    if p["clip"].is_object() {
        ensure!(matches!(media_kind.as_str(), "Escuta" | "Vídeo"), "A obra não tem uma faixa de reprodução.");
        payload["pos"] = p["clip"]["start"].clone();
        payload["end"] = p["clip"]["end"].clone();
        payload["exactClip"] = json!(true);
    }
    // Only the new reader protocol stages temporary attachments. Existing
    // manual imports and the extension retain their original media handling.
    let stage = if !lazy && p["captureId"].is_string() {
        Some(capture::Stage::new(root)?)
    } else { None };
    let (word, synthetic, mut image, voice, synth) = if lazy {
        (String::new(), false, String::new(), String::new(), false)
    } else {
        media::prepare(
            stage.as_ref().map_or(root, |s| s.root()),
            &payload,
            audio_source.as_deref().unwrap_or(&path),
            if audio_source.is_some() {
                "Escuta"
            } else {
                &media_kind
            },
            previous,
        )?
    };
    // Preserve the actual video frame or scan. For sources without one, reuse
    // locally stored cover art, including artwork embedded in an audiobook.
    if image.is_empty() {
        let cover: String =
            c.query_row("SELECT COALESCE(NULLIF(w.cover,''),i.cover,'') FROM works w LEFT JOIN chapter_sets g ON g.listening=w.id LEFT JOIN identifications i ON i.work=COALESCE(g.book,w.id) WHERE w.id=?", [workid], |r| r.get(0))?;
        let f = Path::new(&cover);
        if card_media::relative(root,f).is_ok()
            && matches!(f.extension().and_then(|s|s.to_str()),Some("jpg"|"webp"|"png"|"jpeg"))
        {
            image = cover;
        } else if media_kind == "Escuta" || audio_source.is_some() {
            let source = Path::new(audio_source.as_deref().unwrap_or(&path));
            if source.is_absolute()
                && source.is_file()
                && source
                    .extension()
                    .is_some_and(|x| !x.eq_ignore_ascii_case("wav"))
            {
                image = media::clip(root, source, 0., 0.001, true, 0).unwrap_or_default();
                if !image.is_empty() {
                    let title:String=c.query_row("SELECT title FROM works WHERE id=?",[workid],|r|r.get(0))?;
                    let cover=card_media::cover(root,&title,&std::fs::read(&image)?)?;
                    card_media::discard(root,Path::new(&image));
                    image=cover.to_string_lossy().into_owned();
                    c.execute(
                        "UPDATE works SET cover=? WHERE id=?",
                        params![image, workid],
                    )?;
                }
            }
        }
    }
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = stamp();
    if let Some(result) = request.replay(&tx)? { return Ok(result); }
    capture::check_source(&tx, p, &path)?;
    if let Some((key, _, _)) = &old {
        ensure!(tx.prepare("SELECT 1 FROM cards WHERE id=? AND deck=? AND term=? AND reading=? AND kind=?
                AND (?<>'' OR (definition=? AND source=?)) AND id NOT IN (SELECT card FROM card_trash)")?
            .exists(params![key,deck,term,reading,kind,existing,definition,source])?,
            "O cartão de destino mudou. Confira a seleção antes de salvar.");
    }
    let mut cid = id();
    let previous_missing = previous.is_empty() || old.as_ref().is_some_and(|x| x.2) && !synthetic;
    let created = if let Some((key, _, _)) = old {
        cid = key;
        false
    } else {
        let inserted=tx.execute("INSERT OR IGNORE INTO cards(id,sense,term,reading,definition,source,created,word_audio,word_synth,deck,kind) VALUES(?,?,?,?,?,?,?,?,?,?,?)",params![cid,sense,term,reading,definition,source,now,word,synthetic,text(p,"deck"),kind])?;
        if inserted == 0 {
            cid = tx.query_row(
                "SELECT id FROM cards WHERE sense=? AND deck=? AND term=? AND reading=? AND kind=? AND definition=? AND source=? AND id NOT IN (SELECT card FROM card_trash)",
                params![sense, deck,term,reading,kind,definition,source],
                |r| r.get(0),
            )?
        }
        inserted > 0
    };
    if !created && previous_missing && !word.is_empty() {
        tx.execute(
            "UPDATE cards SET word_audio=?,word_synth=? WHERE id=? AND (word_audio='' OR ?=0)",
            params![word, synthetic, cid, synthetic],
        )?;
    }
    if let Some(labels) = p["labels"].as_str().filter(|s| !s.trim().is_empty()) {
        tx.execute(
            "INSERT OR IGNORE INTO tags VALUES (?,?)",
            params![cid, labels],
        )?;
    }
    if source == "Nagi" {
        if let Some(usage) = text(p, "ref").strip_prefix("nagi:") {
            tx.execute(
                "INSERT OR IGNORE INTO learning_cards(usage,card) VALUES (?,?)",
                params![usage, cid],
            )?;
        }
    }
    let eid = id();
    let inserted = tx.execute(
        "INSERT OR IGNORE INTO examples VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        params![
            eid,
            cid,
            workid,
            sentence,
            target,
            offset as i64,
            pos,
            image,
            voice,
            synth,
            now
        ],
    )?;
    if inserted == 0 {
        let example: String = tx.query_row(
            "SELECT id FROM examples WHERE card=? AND work=? AND sentence=? AND target=? AND offset16=? AND pos=?",
            params![cid,workid,sentence,target,offset as i64,pos], |r| r.get(0))?;
        return Ok(json!({"card":cid,"example":example,"duplicate":true}));
    }
    {
        if matches!(media_kind.as_str(), "Escuta" | "Vídeo") {
            examples::remember(&tx, &eid, p)?;
        }
        event(
            &tx,
            "example",
            &eid,
            &json!({"card":cid,"work":workid,"target":target,"sense":sense,"session":p["session"]}),
        )?;
    }
    let result = json!({"card":cid,"example":eid,"created":created,"duplicate":false,"missing":word.is_empty()||voice.is_empty()});
    request.save(&tx,p,&result)?;
    card_media::finish(tx,Some(std::slice::from_ref(&cid)))?;
    Ok(result)
}
pub fn trash(c: &mut Connection, p: &Value) -> Result<Value> {
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let ids = p["ids"].as_array().context("Informe as obras")?;
    let restore = p["restore"].as_bool().context("Operação ausente")?;
    change_trash(&tx, ids, restore)?;
    tx.commit()?;
    Ok(json!(true))
}
pub(crate) fn change_trash(tx: &Connection, ids: &[Value], restore: bool) -> Result<()> {
    for id in ids {
        let id = id.as_str().context("Obra inválida")?;
        ensure!(
            tx.prepare("SELECT 1 FROM works WHERE id=? AND kind<>'Estudo'")?
                .exists([id])?,
            "Obra não encontrada"
        );
        let key = format!("trash:{id}");
        if restore {
            tx.execute("DELETE FROM settings WHERE key=?", [key])?;
        } else {
            tx.execute(
                "INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)",
                params![key,stamp().to_string()],
            )?;
            tx.execute("UPDATE jobs SET state='queued', revision=revision+1 WHERE work=? AND state='running'", [id])?;
        }
    }
    Ok(())
}
pub fn batch(c: &mut Connection, p: &Value) -> Result<Value> {
    let tx = c.transaction()?;
    let ids = p["ids"].as_array().context("Selecione os cartões")?;
    let op = required(p, "op")?;
    for id in ids {
        let id = id.as_str().context("Cartão inválido")?;
        ensure!(
            tx.prepare("SELECT 1 FROM cards WHERE id=? AND id NOT IN (SELECT card FROM card_trash)")?.exists([id])?,
            "Cartão não encontrado"
        );
        match op {
            "reset" => {
                // Invalidate outstanding mobile reviews as well as FSRS and Instant history.
                tx.execute("DELETE FROM offline_pack WHERE card=?", [id])?;
                tx.execute("DELETE FROM reviews WHERE card=?", [id])?;
                tx.execute("UPDATE cards SET mastery='',reps=0,due=0,last_review=0,stability=NULL,difficulty=NULL,fast=NULL WHERE id=?", [id])?;
            }
            "suspend" => {
                tx.execute(
                    "INSERT OR REPLACE INTO settings(key,value) VALUES(?,'1')",
                    [format!("suspended:{id}")],
                )?;
            }
            "resume" => {
                tx.execute(
                    "DELETE FROM settings WHERE key=?",
                    [format!("suspended:{id}")],
                )?;
            }
            "move" => {
                learning::validate_deck(required(p, "value")?.trim())?;
                tx.execute(
                    "UPDATE cards SET deck=? WHERE id=?",
                    [required(p, "value")?.trim(), id],
                )?;
            }
            "addTag" | "removeTag" => {
                let tag = required(p, "value")?.trim();
                ensure!(!tag.contains([',', '，']), "Informe uma etiqueta por vez");
                let labels: String = tx
                    .query_row("SELECT labels FROM tags WHERE card=?", [id], |r| r.get(0))
                    .optional()?
                    .unwrap_or_default();
                let mut list = labels
                    .split([',', '，'])
                    .map(str::trim)
                    .filter(|s| !s.is_empty() && *s != tag)
                    .collect::<Vec<_>>();
                if op == "addTag" {
                    list.push(tag);
                }
                tx.execute(
                    "INSERT OR REPLACE INTO tags(card,labels) VALUES(?,?)",
                    params![id, list.join(", ")],
                )?;
            }
            _ => bail!("Ação desconhecida"),
        }
        event(&tx, "card", id, &json!({"op":op,"value":p["value"]}))?;
    }
    if op=="move" {
        let changed=ids.iter().filter_map(|v|v.as_str().map(str::to_owned)).collect::<Vec<_>>();
        card_media::finish(tx,Some(&changed))?;
    } else {tx.commit()?;}
    Ok(json!(true))
}
pub fn modify(c: &mut Connection, p: &Value) -> Result<Value> {
    let tx = c.transaction()?;
    let key = required(p, "card")?;
    ensure!(!tx.prepare("SELECT 1 FROM card_trash WHERE card=?")?.exists([key])?,"O cartão está na lixeira.");
    if let Some(deck) = p["deck"].as_str() {
        if !tx
            .prepare("SELECT 1 FROM cards WHERE id=? AND deck=?")?
            .exists([key, deck])?
        {
            learning::validate_deck(deck)?;
        }
    }
    tx.execute("UPDATE cards SET term=COALESCE(?,term),reading=COALESCE(?,reading),mastery=COALESCE(?,mastery),deck=COALESCE(?,deck),definition=COALESCE(?,definition) WHERE id=?",params![p["term"].as_str().map(str::trim).filter(|v|!v.is_empty()),p["reading"].as_str().map(str::trim),p["mastery"].as_str(),p["deck"].as_str(),p["definition"].as_str().filter(|s|!s.trim().is_empty()),key])?;
    if let Some(labels) = p["labels"].as_str() {
        tx.execute(
            "INSERT OR REPLACE INTO tags VALUES (?,?)",
            params![key, labels],
        )?;
    }
    if p["definition"].is_string() || p["memo"].is_string() {
        // Plain text stays authoritative for search, mining and older devices.
        for (plain,rich) in [("definition","definitionRich"),("memo","memoRich")] {
            if !p[plain].is_string() {continue;}
            let style=text(p,rich);
            if !style.is_empty() {
                ensure!(style.len()<=1_000_000 && serde_json::from_str::<Value>(style)?.is_array(),
                    "Formatação inválida ou extensa demais.");
                tx.execute("INSERT OR IGNORE INTO card_format(card) VALUES(?)",[key])?;
            }
            tx.execute(&format!("UPDATE card_format SET {plain}=? WHERE card=?"),params![style,key])?;
        }
        tx.execute("DELETE FROM card_format WHERE card=? AND memo='' AND definition=''",[key])?;
    }
    if p["related"].is_string() || p["memo"].is_string() {
        let related = p["related"].as_str().map(str::trim);
        let memo = p["memo"].as_str().map(str::trim);
        tx.execute(
            "INSERT INTO card_extras(card,related,memo) VALUES (?1,coalesce(?2,''),coalesce(?3,''))
             ON CONFLICT(card) DO UPDATE SET related=coalesce(?2,related),memo=coalesce(?3,memo)",
            params![key, related, memo],
        )?;
    }
    if let Some(source) = p["source"].as_str() {
        tx.execute("UPDATE cards SET source=? WHERE id=?",params![source.trim(),key])?;
    }
    if let Some(order) = p["exampleOrder"].as_str() {
        card_care::order(&tx,key,order,true)?;
    }
    if let Some(edits) = p["exampleEdits"].as_array() {
        for e in edits {
            let id = required(e,"id")?;
            let (old,target,offset):(String,String,i64) = tx.query_row(
                "SELECT sentence,target,offset16 FROM examples WHERE id=? AND card=?",
                params![id,key], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?;
            let sentence = text(e,"sentence");
            let word = text(e,"target");
            let start = e["offset16"].as_i64().unwrap_or(-1);
            if let Some(mode) = e["voiceMode"].as_str() {
                let (current, original, enhanced): (String,String,String) = tx.query_row(
                    "SELECT e.voice,v.original,v.enhanced FROM examples e JOIN voice_variants v ON v.example=e.id
                     WHERE e.id=? AND e.card=? AND e.synth=0", params![id,key],
                     |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?;
                let next = match mode {
                    "enhanced" if current == original => enhanced,
                    "original" if current == enhanced => original,
                    _ => anyhow::bail!("O áudio mudou. Reabra o cartão para comparar."),
                };
                ensure!(Path::new(&next).is_file(), "Prévia indisponível. Prepare o áudio novamente.");
                tx.execute("UPDATE examples SET voice=? WHERE id=?",params![next,id])?;
                tx.execute("UPDATE example_source SET lock_voice=1 WHERE example=?", [id])?;
            }
            if old != sentence || word != target || start != offset {
                let utf16:Vec<_> = sentence.encode_utf16().collect();
                let selected:Vec<_> = word.encode_utf16().collect();
                ensure!(start>=0 && !word.trim().is_empty() &&
                    utf16.get(start as usize..).is_some_and(|v|v.starts_with(&selected)),
                    "O destaque precisa aparecer na frase.");
                tx.execute("UPDATE examples SET sentence=?,target=?,offset16=? WHERE id=?",
                    params![sentence,word,start,id])?;
                tx.execute("UPDATE example_source SET lock_text=1 WHERE example=?", [id])?;
            }
            // Omitted Anki fields belong to the imported note, not the sentence editor.
            if ["translation","prompt","focus"].iter().any(|&k| e[k].is_string()) {
                tx.execute("INSERT INTO anki_context(example,translation,prompt,focus)
                    VALUES(?1,coalesce(?2,''),coalesce(?3,''),coalesce(?4,''))
                    ON CONFLICT(example) DO UPDATE SET translation=coalesce(?2,translation),
                    prompt=coalesce(?3,prompt),focus=coalesce(?4,focus)",
                    params![id,e["translation"].as_str(),e["prompt"].as_str(),e["focus"].as_str()])?;
            }
        }
    }
    event(&tx, "card", key, p)?;
    if p["deck"].is_string() || p["term"].is_string() || p["reading"].is_string(){
        card_media::finish(tx,Some(&[key.to_owned()]))?;
    } else {tx.commit()?;}
    Ok(json!(true))
}
pub fn backup(c: &Connection, root: &Path, dest: &Path) -> Result<Value> {
    use std::io::Write;
    let dir = dest.join(format!(
        "Nagi-{}-{}",
        chrono::Local::now().format("%Y%m%d-%H%M%S"),
        &id()[..6]
    ));
    std::fs::create_dir(&dir)?;
    let files = dir.join("media");
    std::fs::create_dir(&files)?;
    c.backup(
        rusqlite::MAIN_DB,
        dir.join("study.sqlite"),
        None::<fn(rusqlite::backup::Progress)>,
    )?;
    let db = Connection::open(dir.join("study.sqlite"))?;
    let mut manifest = std::fs::File::create_new(dir.join("arquivos.sha256"))?;
    for raw in db.prepare("SELECT word_audio FROM cards UNION SELECT image FROM examples UNION SELECT voice FROM examples UNION SELECT cover FROM works UNION SELECT path FROM anki_media UNION SELECT cover FROM identifications WHERE cover IS NOT NULL")?.query_map([],|r|r.get::<_,String>(0))?{
 let s=raw?;if s.is_empty(){continue;}
 let f=Path::new(&s);
 let name=card_media::relative(root,f)?;
 let output=files.join(name);
 std::fs::create_dir_all(output.parent().context("Anexo inválido")?)?;
 let bytes=std::fs::read(f)?;
 std::fs::write(output,&bytes)?;
 writeln!(manifest,"{:x}  {}",Sha256::digest(&bytes),name.to_string_lossy())?;
 }
    ensure!(
        db.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))? == "ok",
        "Falha ao conferir cópia"
    );
    std::fs::write(
        dir.join("LEIA-ME.txt"),
        "Coleção Nagi 0.1. Restaure study.sqlite e a pasta media no mesmo diretório de dados do aplicativo fechado. Não sobrescreva a coleção atual sem guardar uma cópia. Os arquivos originais das obras e os índices dos dicionários são separados.",
    )?;
    Ok(json!(dir))
}
