use super::*;

fn sandbox() -> Result<PathBuf> {
    let root = std::env::temp_dir()
        .join("nagi-test")
        .join(uuid::Uuid::new_v4().to_string());
    data::open(&root)?.execute(
        "INSERT INTO works(id,title,kind,changed) VALUES('fixture','テスト','Novel',0)",
        [],
    )?;
    Ok(root)
}
fn capture() -> Value {
    json!({"term":"海","reading":"うみ","kind":"term","definition":"mar","source":"teste","ref":"1","target":"海","sentence":"🌊海に行く。","work":"fixture","offset16":2,"pos":0,"deck":"Imersão"})
}
#[test]
fn attach_example_to_reviewed_card_keeps_schedule_and_definition() -> Result<()> {
    let root = sandbox()?;
    let mut c = data::open(&root)?;
    let first = data::capture(&root, &mut c, &capture())?;
    let id = first["card"].as_str().unwrap();
    c.execute("UPDATE cards SET reps=7,due=123456,definition='oceano' WHERE id=?", [id])?;
    let mut next = capture();
    next["card"] = json!(id);
    next["captureId"] = json!(uuid::Uuid::new_v4().to_string());
    next["sentence"] = json!("青い海です。");
    next["pos"] = json!(8);
    let result = data::capture(&root,&mut c,&next)?;
    assert_eq!(result["card"], id);
    assert_eq!(result["created"], false);
    next["captureId"] = json!(uuid::Uuid::new_v4().to_string());
    assert_eq!(data::capture(&root,&mut c,&next)?["duplicate"],true);
    assert!(c.prepare("SELECT 1 FROM cards WHERE id=? AND definition='oceano' AND reps=7 AND due=123456")?.exists([id])?);
    assert_eq!(c.query_row("SELECT COUNT(*) FROM examples WHERE card=?",[id],|row|row.get::<_,i64>(0))?,2);
    Ok(())
}
#[test]
fn gpu_settings_survive_reopening_and_reject_invalid_values() -> Result<()> {
    let root = sandbox()?;
    let set = |args: Value| execute(&root, "accelerator", &args, None);
    assert_eq!(set(json!({}))?["device"], "auto");
    set(json!({"device":"cpu","model":"kanaria"}))?;
    assert!(set(json!({"device":"auto","model":"online"})).is_err());
    let stored = set(json!({}))?;
    assert_eq!(stored["device"], "cpu");
    assert_eq!(stored["model"], "kanaria");
    assert!(!accelerator::enabled(&data::open(&root)?));
    assert!(!accelerator::Audio::Kitsune(4).available(&root));
    assert!(!accelerator::Audio::Kanaria(4).available(&root));
    Ok(())
}

#[test]
fn distinguish_comic_epub_from_an_illustrated_novel() -> Result<()> {
    use std::io::Write;
    let root = sandbox()?;
    for (layout, expected) in [("pre-paginated", "Mangá"), ("reflowable", "Novel")] {
        let path = root.join(format!("{layout}.epub"));
        let mut z = zip::ZipWriter::new(std::fs::File::create_new(&path)?);
        z.start_file("OEBPS/book.opf", zip::write::SimpleFileOptions::default())?;
        write!(
            z,
            r#"<package><metadata><meta property="rendition:layout">{layout}</meta></metadata>
            <manifest><item media-type="image/jpeg"/><item media-type="image/png"/></manifest></package>"#
        )?;
        z.finish()?;
        assert_eq!(
            execute(
                &root,
                "library",
                &json!({"op":"epubKind","path":path}),
                None
            )?,
            expected
        );
    }
    Ok(())
}

#[test]
fn image_spine_and_old_omf_imports_reach_ocr_without_changing_work_ids() -> Result<()> {
    use std::io::Write;
    let root = sandbox()?;
    let mut db = data::open(&root)?;
    for (index, suffix) in ["epub", "zip"].iter().enumerate() {
        let path = root.join(format!("青空 第{}巻.{suffix}", index + 1));
        let mut archive = zip::ZipWriter::new(std::fs::File::create_new(&path)?);
        let opts = zip::write::SimpleFileOptions::default();
        archive.start_file("OPS/advanced.opf", opts)?;
        archive.write_all(b"<package/>")?;
        archive.start_file("OPS/standard.opf", opts)?;
        let omf = if index == 1 { r#"<meta property="omf:version">1.0</meta>"# } else { "" };
        write!(archive, r#"<package><metadata>{omf}</metadata><manifest>
            <item id="i1" media-type="image/jpeg" href="1.jpg"/>
            <item id="i2" media-type="image/jpeg" href="2.jpg"/></manifest>
            <spine><itemref idref="i1"/><itemref idref="i2"/></spine></package>"#)?;
        archive.finish()?;
        let raw = data::add_work(&mut db, &json!({"path":path,"kind":"Novel","title":format!("青空 {}",index + 1)}))?;
        let key = raw.as_str().unwrap();
        assert_eq!(data::work(&db,key)?.1, "Mangá");
        if index == 1 {
            db.execute("UPDATE works SET kind='Novel',position=18 WHERE id=?", [key])?;
            db.execute("UPDATE editions SET kind='Novel' WHERE id=(SELECT edition FROM parts WHERE work=?)", [key])?;
            db.execute("UPDATE jobs SET state='done' WHERE work=?", [key])?;
            db.execute("INSERT INTO identifications(work,local,state) VALUES(?,'{}','ambiguous')", [key])?;
            data::trash(&mut db, &json!({"ids":[key],"restore":false}))?;
            let reset = || json!({"op":"reset"});
            assert_eq!(library::action(&root,&mut db,&reset(),None)?, 1);
            assert_eq!(library::action(&root,&mut db,&reset(),None)?, 0);
            let ok = db.prepare("SELECT 1 FROM works w JOIN jobs j ON j.work=w.id
                JOIN parts p ON p.work=w.id JOIN editions e ON e.id=p.edition
                WHERE w.id=? AND w.kind='Mangá' AND w.position=18 AND e.kind='Mangá'
                AND j.state='queued' AND NOT EXISTS(SELECT 1 FROM identifications WHERE work=w.id)")?
                .exists([key])?;
            assert!(ok);
            assert!(db.prepare("SELECT 1 FROM settings WHERE key='trash:'||?1")?.exists([key])?);
            let again = data::add_work(&mut db, &json!({"path":path,"kind":"Mangá","title":"青空"}))?;
            assert_eq!(again, raw);
            assert!(!db.prepare("SELECT 1 FROM settings WHERE key='trash:'||?1")?.exists([key])?);
        }
    }
    Ok(())
}

#[test]
fn replacing_a_definition_preserves_study_and_imported_fields() -> Result<()> {
    let root = sandbox()?;
    let mut db = data::open(&root)?;
    let first = data::capture(&root, &mut db, &capture())?;
    let card = required(&first, "card")?;
    let example = required(&first, "example")?;
    db.execute("UPDATE cards SET reps=17, due=555, word_audio='word.wav' WHERE id=?", [card])?;
    db.execute("UPDATE examples SET voice='sample.wav' WHERE id=?", [example])?;
    let style = r#"[["b","",["mar"]]]"#;
    data::modify(&mut db, &json!({"card": card, "definition":"mar", "definitionRich":style,
        "related":"波", "memo":"oceano", "memoRich":style,
        "exampleEdits":[{"id":example, "sentence":"🌊海に行く。","offset16":2,"target":"海",
            "translation":"vou ao mar","prompt":"pergunta","focus":"海"}]}))?;
    data::modify(&mut db, &json!({"card":card,"definition":"大きな水の広がり。","definitionRich":"",
        "source":"国語辞典","exampleEdits":[{"id":example,"sentence":"海に行く。","target":"海","offset16":0}]}))?;
    drop(db);
    let mut db = data::open(&root)?;
    assert!(db.prepare("SELECT 1 FROM cards c JOIN card_format f ON f.card=c.id
        JOIN card_extras x ON x.card=c.id JOIN examples e ON e.card=c.id
        JOIN anki_context a ON a.example=e.id WHERE c.id=?1 AND e.id=?2 AND c.reps=17
        AND c.due=555 AND c.word_audio='word.wav' AND c.definition='大きな水の広がり。'
        AND c.source='国語辞典' AND f.definition='' AND f.memo=?3 AND x.memo='oceano' AND x.related='波'
        AND e.voice='sample.wav' AND e.sentence='海に行く。' AND a.translation='vou ao mar'
        AND a.prompt='pergunta' AND a.focus='海'")?.exists(params![card,example,style])?);
    let mut new_capture = capture();
    new_capture["definition"] = json!("大きな水の広がり。");
    new_capture["source"] = json!("国語辞典");
    new_capture["ref"] = json!("new");
    assert_eq!(data::capture(&root, &mut db, &new_capture)?["card"],card);
    assert_ne!(data::capture(&root, &mut db, &capture())?["card"],card);
    Ok(())
}

#[test]
fn one_sense_multiple_contexts() -> Result<()> {
    let dir = sandbox()?;
    let mut c = data::open(&dir)?;
    let mut v = capture();
    v["offset16"] = json!(1);
    assert!(data::capture(&dir, &mut c, &v).is_err());
    v = capture();
    let first = data::capture(&dir, &mut c, &v)?;
    assert_eq!(first["created"], true);
    assert_eq!(data::capture(&dir, &mut c, &v)?["duplicate"], true);
    v["sentence"] = json!("海に行った。");
    v["offset16"] = json!(0);
    assert_eq!(data::capture(&dir, &mut c, &v)?["card"], first["card"]);
    v["definition"] = json!("imensidão");
    v["ref"] = json!("2");
    assert_eq!(data::capture(&dir, &mut c, &v)?["created"], true);
    let state = execute(&dir, "snapshot", &json!({}), None)?;
    assert_eq!(state["cards"].as_array().unwrap().len(), 2);
    assert_eq!(state["examples"].as_array().unwrap().len(), 3);
    Ok(())
}
#[test]
fn pass_fail_only_and_idempotent() -> Result<()> {
    let dir = sandbox()?;
    let mut c = data::open(&dir)?;
    let card = data::capture(&dir, &mut c, &capture())?;
    let id = required(&card, "card")?;
    let options = review::next(&c, id, stamp())?;
    assert_eq!(options.as_array().unwrap().len(), 2);
    assert_eq!(options[0]["grade"], 1);
    assert_eq!(options[1]["grade"], 3);
    assert_eq!(options[0]["delay"], 60_000);
    for n in [0, 2, 4, 5] {
        assert!(review::grade(&mut c, &json!({"id":"bad","card":id,"grade":n,"reps":0})).is_err());
    }
    let good = json!({"id":"a","grade":3,"reps":0,"card":id});
    let result = review::grade(&mut c, &good)?;
    assert!(result["due"].as_i64().unwrap() > stamp());
    assert_eq!(review::grade(&mut c, &good)?["repeat"], true);
    assert!(review::grade(&mut c, &json!({"id":"b","grade":1,"reps":0,"card":id})).is_err());
    review::grade(&mut c, &json!({"id":"c","grade":1,"reps":1,"card":id}))?;
    let state = execute(&dir, "snapshot", &json!({}), None)?;
    assert_eq!(state["cards"][0]["reps"], 2);
    assert_eq!(state["reviews"].as_array().unwrap().len(), 2);
    assert_eq!(
        state["cards"][0]["due"].as_i64().unwrap()
            - state["cards"][0]["last_review"].as_i64().unwrap(),
        60_000
    );
    Ok(())
}
#[test]
fn session_progress_and_backup() -> Result<()> {
    let dir = sandbox()?;
    let mut c = data::open(&dir)?;
    for n in [15, 30, 46] {
        data::session(
            &mut c,
            &json!({"work":"fixture","id":"same","seconds":n,"position":n}),
        )?;
    }
    let item = data::capture(&dir, &mut c, &capture())?;
    assert!(rows(&c, "SELECT word_audio FROM cards", [])?[0]["word_audio"] == "");
    let file = dir.join("media").join("recording.wav");
    std::fs::write(&file, b"test")?;
    c.execute(
        "UPDATE cards SET word_audio=? WHERE id=?",
        params![file.to_string_lossy(), required(&item, "card")?],
    )?;
    let backup = data::backup(&c, &dir, &dir)?;
    let folder = PathBuf::from(backup.as_str().unwrap());
    assert_eq!(std::fs::read_dir(folder.join("media"))?.count(), 1);
    let copy = Connection::open(folder.join("study.sqlite"))?;
    assert_eq!(
        copy.query_row("SELECT sum(seconds) FROM sessions", [], |r| r
            .get::<_, i64>(0))?,
        46
    );
    assert_eq!(
        copy.query_row("SELECT position FROM works", [], |r| r.get::<_, f64>(0))?,
        46.
    );
    Ok(())
}
#[test]
fn offline_answers_replayed_once_even_if_late() -> Result<()> {
    let dir = sandbox()?;
    let mut db = data::open(&dir)?;
    let mut input = capture();
    input["definition"] = json!("</script><script>bad()</script>");
    let item = data::capture(&dir, &mut db, &input)?;
    let card = required(&item, "card")?;
    let file = dir.join("media").join("recording.wav");
    std::fs::write(&file, b"test")?;
    db.execute(
        "UPDATE cards SET word_audio=? WHERE id=?",
        params![file.to_string_lossy(), card],
    )?;
    let path = dir.join("session.html");
    let pack = transfer::export(
        &dir,
        &mut db,
        &json!({"cards":[card],"path":path,"media":true}),
    )?;
    let html = std::fs::read_to_string(path)?;
    assert!(!html.contains("<script>bad()"));
    assert!(!html.contains(&dir.to_string_lossy().replace("\\", "\\\\")));
    assert!(html.contains("data:audio/wav;base64,"));
    let at = stamp();
    std::thread::sleep(std::time::Duration::from_millis(8));
    review::grade(
        &mut db,
        &json!({"card":card,"id":"local","reps":0,"grade":3}),
    )?;
    let vote = json!({"grade":1,"duration":13,"card":card,"stamp":at,"example":item["example"]});
    let bad = json!({"id":pack["id"],"version":1,"votes":[vote,{"card":"unknown","grade":2}]});
    assert!(transfer::merge(&mut db, &bad).is_err());
    assert_eq!(
        db.query_row("SELECT count(*) FROM reviews", [], |r| r.get::<_, i64>(0))?,
        1
    );
    let batch = json!({"id":pack["id"],"version":1,"votes":[vote]});
    assert_eq!(transfer::merge(&mut db, &batch)?["applied"], 1);
    assert_eq!(transfer::merge(&mut db, &batch)?["repeated"], 1);
    let mut conflict = batch.clone();
    conflict["votes"][0]["example"] = json!("different");
    assert!(transfer::merge(&mut db, &conflict).is_err());
    conflict["votes"][0]["example"] = item["example"].clone();
    conflict["votes"][0]["grade"] = json!(3);
    assert!(transfer::merge(&mut db, &conflict).is_err());
    let state = execute(&dir, "snapshot", &json!({}), None)?;
    assert_eq!(state["cards"][0]["reps"], 2);
    assert_eq!(state["reviews"][0]["grade"], 3);
    assert_eq!(state["cards"][0]["due"], state["reviews"][0]["due"]);
    assert_eq!(state["reviews"][1]["due"], at + 60_000);
    assert!(state["instant"].is_null());
    let srs = dir.join("srs");
    std::fs::create_dir_all(&srs)?;
    std::fs::copy(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../.tools/rwkv-model/sm113_weights.int8.bin"),
        srs.join("sm113_weights.int8.bin"),
    )?;
    let restored = execute(&dir, "snapshot", &json!({}), None)?;
    assert!(restored["instant"]["scores"][card].is_number());
    assert_eq!(state["reviews"], restored["reviews"]);
    assert_eq!(state["cards"], restored["cards"]);
    Ok(())
}
#[test]
fn catalog_keeps_user_tracking_and_deduplicates() -> Result<()> {
    let dir = sandbox()?;
    let mut db = data::open(&dir)?;
    let id=catalog::register(&dir,&mut db,&json!({"key":"jiten:100","alias":"anilist:17","kind":"Anime","title":"朝","status":"Planejada","words":500}))?["id"].clone();
    data::session(
        &mut db,
        &json!({"work":id,"units":5,"total":12,"rating":9,"unit":"episódios","status":"Em andamento"}),
    )?;
    let update = catalog::register(&dir, &mut db, &json!({"key":"anilist:17","mal":227}))?;
    assert_eq!(update["id"], id);
    let snapshot = execute(&dir, "snapshot", &json!({}), None)?;
    let item = snapshot["works"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == id)
        .unwrap();
    assert_eq!(item["units"], 5);
    assert_eq!(item["rating"], 9);
    assert_eq!(item["status"], "Em andamento");
    assert_eq!(
        serde_json::from_str::<Value>(required(item, "metadata")?)?["words"],
        500
    );
    let confirmation = json!({
        "op":"save", "work":id, "state":"manual", "expectedState":null, "expectedKey":"",
        "local":{"title":"朝", "kind":"Anime"},
        "result":{"title":"朝", "kind":"Anime", "key":"anilist:1818", "year":2024},
        "suggestions":[]
    });
    assert_eq!(catalog::identify(&dir, &mut db, &confirmation, None)?, json!(true));
    assert!(catalog::identify(&dir, &mut db, &confirmation, None).is_err());
    let mut late = confirmation.clone();
    late["state"] = json!("matched");
    late["result"]["key"] = json!("anilist:17");
    assert_eq!(catalog::identify(&dir, &mut db, &late, None)?, json!(false));
    let updated = execute(&dir, "snapshot", &json!({}), None)?;
    let row = updated["works"].as_array().unwrap().iter().find(|r| r["id"] == id).unwrap();
    assert_eq!(row["identityKey"], "anilist:1818");
    assert_eq!(serde_json::from_str::<Value>(required(row, "metadata")?)?["year"], 2024);
    assert_eq!(row["units"], 5);
    assert_eq!(row["rating"], 9);
    assert!(catalog::preview_cover("https://example.com/bad.png").is_err());
    Ok(())
}

#[test]
fn migrate_preserves_links_and_keeps_a_verified_backup() -> Result<()> {
    let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    std::fs::create_dir_all(&root)?;
    let db = Connection::open(root.join("study.sqlite"))?;
    db.execute_batch(include_str!("schema.sql"))?;
    db.execute_batch("PRAGMA user_version=1; INSERT INTO works(id,title,kind,path,position,changed) VALUES('old','旧','Novel','D:/lost/book.txt',5,0);INSERT INTO annotations VALUES('old','sync','[1]');")?;
    drop(db);
    let c = data::open(&root)?;
    assert_eq!(
        rows(
            &c,
            "SELECT work,position FROM files JOIN works ON works.id=files.work",
            []
        )?[0],
        json!({"work":"old","position":5.0})
    );
    assert_eq!(
        rows(&c, "SELECT value FROM annotations", [])?[0]["value"],
        "[1]"
    );
    drop(c);
    drop(data::open(&root)?);
    assert_eq!(
        std::fs::read_dir(&root)?
            .flatten()
            .filter(|x| x.file_name().to_string_lossy().starts_with("study-antes-"))
            .count(),
        1
    );
    Ok(())
}
#[test]
fn monitor_series_stability_moves_outage_resume() -> Result<()> {
    use std::fs;
    let root = sandbox()?;
    let dir = root.with_file_name(uuid::Uuid::new_v4().to_string());
    let season = dir.join("Umibe").join("Season 1");
    fs::create_dir_all(&season)?;
    let mut c = data::open(&root)?;
    library::action(&root, &mut c, &json!({"op":"watch","path":dir}), None)?;
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/fixtures/Umibe.mp4");
    let mut buf = fs::read(&src)?;
    for i in 1..=12 {
        buf.push(i);
        fs::write(season.join(format!("Parte {i}.mp4")), &buf)?;
    }
    let part = season.join("Parte 13.mp4");
    fs::write(&part, [1u8, 2])?;
    library::scan(&mut c, 0)?;
    assert_eq!(rows(&c, "SELECT count(*) n FROM files", [])?[0]["n"], 0);
    library::scan(&mut c, 3000)?;
    assert_eq!(rows(&c, "SELECT count(*) n FROM files", [])?[0]["n"], 12);
    assert_eq!(rows(&c, "SELECT count(*) n FROM editions", [])?[0]["n"], 1);
    fs::copy(&src, &part)?;
    library::scan(&mut c, 4000)?;
    library::scan(&mut c, 8000)?;
    fs::write(
        part.with_extension("ja.srt"),
        "1\n00:00:01,000 --> 00:00:02,000\n海\n",
    )?;
    library::scan(&mut c, 9000)?;
    library::scan(&mut c, 13000)?;
    let key = data::add_work(
        &mut c,
        &json!({"path":part,"kind":"Vídeo","title":"Repetido"}),
    )?;
    let key = key.as_str().unwrap();
    assert!(data::work(&c, key)?.2.ends_with("ja.srt"));
    assert_eq!(rows(&c, "SELECT count(*) n FROM files", [])?[0]["n"], 13);
    data::session(
        &mut c,
        &json!({"work":key,"position":11.,"manual":true,"seconds":10}),
    )?;
    library::action(&root, &mut c, &json!({"op":"priority","work":key}), None)?;
    let j = library::action(&root, &mut c, &json!({"op":"next"}), None)?;
    assert_eq!(j["work"], key);
    library::action(&root, &mut c, &json!({"op":"pause","value":true}), None)?;
    assert_eq!(
        library::action(
            &root,
            &mut c,
            &json!({"op":"progress","work":key,"revision":j["revision"],"page":1,"done":2,"total":10,"body":"音"}),
            None
        )?,
        false
    );
    drop(c);
    let mut c = data::open(&root)?;
    assert_eq!(
        library::action(&root, &mut c, &json!({"op":"next"}), None)?,
        Value::Null
    );
    library::action(&root, &mut c, &json!({"op":"pause","value":false}), None)?;
    assert_eq!(
        library::action(&root, &mut c, &json!({"op":"next"}), None)?["done"],
        2
    );
    fs::rename(&season, dir.join("Outra"))?;
    library::scan(&mut c, 14000)?;
    library::scan(&mut c, 18000)?;
    assert!(Path::new(&data::work(&c, key)?.0).starts_with(root.join("Biblioteca")));
    let origin: String = c.query_row(
        "SELECT source FROM media_origins WHERE work=?",
        [key],
        |r| r.get(0),
    )?;
    assert!(origin.contains("Outra"));
    assert_eq!(rows(&c, "SELECT count(*) n FROM files", [])?[0]["n"], 13);
    let unplug = dir.with_extension("unplugged");
    fs::rename(&dir, &unplug)?;
    library::scan(&mut c, 19000)?;
    assert_eq!(
        rows(&c, "SELECT count(*) n FROM files WHERE online", [])?[0]["n"],
        13
    );
    fs::rename(&unplug, &dir)?;
    library::scan(&mut c, 20000)?;
    library::scan(&mut c, 24000)?;
    assert_eq!(
        rows(&c, "SELECT count(*) n FROM files WHERE online", [])?[0]["n"],
        13
    );
    assert_eq!(
        rows(&c, "SELECT position FROM works WHERE id=?", [key])?[0]["position"],
        11.
    );
    fs::remove_file(dir.join("Outra/Parte 13.ja.srt"))?;
    let v = execute(&root, "openWork", &json!({"id":key}), None)?;
    assert!(
        text(&v, "sub").contains("海") && !text(&v, "sub").contains("朝、海"),
        "A legenda importada deve continuar disponível após a remoção do original"
    );
    Ok(())
}
#[test]
fn replace_only_one_example_without_regrading() -> Result<()> {
    let root = sandbox()?;
    let mut c = data::open(&root)?;
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/fixtures/Umibe.mp4");
    let work = data::add_work(&mut c, &json!({"title":"Umibe","path":src,"kind":"Vídeo"}))?;
    let mut p = capture();
    let card = data::capture(&root, &mut c, &p)?["card"].clone();
    p["work"] = work.clone();
    p["sentence"] = json!("海に行った。");
    p["offset16"] = json!(0);
    for s in [1., 12.] {
        p["cue"] = json!({"body":"海に行った。","s":s,"e":s+2.,"before":"空","after":"朝"});
        p["pos"] = json!(s);
        p["end"] = json!(s + 2.);
        if s > 10. {
            p["imageFile"] = json!(Path::new(env!("CARGO_MANIFEST_DIR")).join("icons/128x128.png"));
        }
        data::capture(&root, &mut c, &p)?;
    }
    review::grade(
        &mut c,
        &json!({"id":"v","card":card,"reps":0,"grade":3,"duration":900}),
    )?;
    let before = rows(&c, "SELECT * FROM cards", [])?;
    let original = rows(&c, "SELECT * FROM examples ORDER BY pos", [])?;
    let mut req = json!({"work":work,"revision":1,"cues":[{"s":1.,"e":3.,"body":"海に行った。"},{"s":10.,"e":11.,"body":"空"},{"s":12.4,"e":14.4,"body":"「海に行った。」"},{"s":16.,"e":17.,"body":"朝"}]});
    assert_eq!(examples::reconcile(&root, &mut c, &req)?["updated"], 1);
    assert_eq!(examples::reconcile(&root, &mut c, &req)?["updated"], 0);
    let after = rows(&c, "SELECT * FROM examples ORDER BY pos", [])?;
    assert_eq!(after.as_array().unwrap().len(), 3);
    assert_eq!(original[0], after[0]);
    assert_eq!(original[1], after[1]);
    assert_eq!(original[2]["image"], after[2]["image"]);
    assert_ne!(original[2]["voice"], after[2]["voice"]);
    assert_eq!(after[2]["offset16"], 1);
    assert_eq!(before, rows(&c, "SELECT * FROM cards", [])?);
    assert_eq!(rows(&c, "SELECT count(*) n FROM reviews", [])?[0]["n"], 1);
    req["cues"][2]["s"] = json!(12.5);
    req["cues"]
        .as_array_mut()
        .unwrap()
        .push(json!({"s":16.5,"e":17.5,"body":"海に行った。"}));
    assert_eq!(examples::reconcile(&root, &mut c, &req)?["pending"], 1);
    assert_eq!(after, rows(&c, "SELECT * FROM examples ORDER BY pos", [])?);
    Ok(())
}
#[test]
fn passages_rebuilt_only_for_current_revision() -> Result<()> {
    let root = sandbox()?;
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/fixtures/Umibe.txt");
    let w = execute(
        &root,
        "addWork",
        &json!({"kind":"Novel","title":"Umibe","path":src}),
        None,
    )?;
    let op = |v: Value| execute(&root, "library", &v, None);
    let job = op(json!({"op":"next"}))?;
    let old = json!({"op":"finish","work":w,"revision":job["revision"],"state":"done","lines":[{"body":"朝"},{"body":"海と空"}]});
    assert_eq!(op(old.clone())?, true);
    assert_eq!(op(json!({"op":"find","query":"海"}))?[0]["position"], 1.0);
    let sample=op(json!({"op":"studySample","work":w}))?;
    assert_eq!(sample["characters"],4);
    assert_eq!(sample["lines"][1]["body"],"海と空");
    let examples = json!({"op":"findExamples","stem":"海","term":"海"});
    assert_eq!(op(examples.clone())?, json!([]));
    let all = json!({"op":"findExamples","stem":"海","term":"海","includeFuture":true});
    let matches = op(all.clone())?;
    assert_eq!(matches[0]["line"], 1);
    assert_eq!(matches[0]["processingRevision"], job["revision"]);
    let c = data::open(&root)?;
    c.execute("UPDATE works SET position=1 WHERE id=?",[w.as_str().unwrap()])?;
    assert_eq!(op(examples)?, matches);
    assert_eq!(op(json!({"op":"findExamples","term":"あさ","stem":"あさ","readingStem":"朝"}))?[0]["line"], 0);
    op(json!({"op":"retry","work":w}))?;
    assert_eq!(op(all)?, json!([]));
    let new = op(json!({"op":"next"}))?;
    assert_eq!(op(old)?, false);
    op(
        json!({"op":"finish","work":w,"revision":new["revision"],"state":"done","lines":[{"body":"空と山","s":2.7}]}),
    )?;
    assert_eq!(op(json!({"op":"find","query":"海"}))?, json!([]));
    assert_eq!(op(json!({"op":"find","query":"山"}))?[0]["position"], 2.7);
    Ok(())
}
#[test]
fn study_sample_reaches_end_of_long_passages_and_respects_position() -> Result<()> {
    let root=sandbox()?;
    let src=Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/fixtures/Umibe.txt");
    let w=execute(&root,"addWork",&json!({"kind":"Novel","title":"Umibe","path":src}),None)?;
    let op=|v:Value| execute(&root,"library",&v,None);
    let job=op(json!({"op":"next"}))?;
    let lines=(0..1200).map(|i|json!({"body":if i<600 {"猫。".repeat(60)} else {"犬。".repeat(60)}})).collect::<Vec<_>>();
    assert_eq!(op(json!({"op":"finish","work":w,"revision":job["revision"],"state":"done","lines":lines}))?,true);
    let sample=op(json!({"op":"studySample","work":w}))?;
    let text=sample["lines"].as_array().unwrap().iter().map(|r|r["body"].as_str().unwrap()).collect::<String>();
    assert_eq!(text.chars().count(),72000);
    assert_eq!(text.matches('猫').count(),text.matches('犬').count());
    let q=json!({"op":"findExamples","work":w,"term":"猫","stem":"猫","includeFuture":true});
    let result=op(q)?;
    assert_eq!(result.as_array().unwrap().len(),400);
    assert_eq!(result[0]["line"],0);
    assert_eq!(result[399]["line"],599);
    let c=data::open(&root)?;
    c.execute("UPDATE works SET position=80 WHERE id=?",[w.as_str().unwrap()])?;
    let visible=op(json!({"op":"findExamples","term":"猫","stem":"猫"}))?;
    assert_eq!(visible.as_array().unwrap().len(),81);
    Ok(())
}
#[test]
fn manga_revision_and_manual_correction_survive_retry() -> Result<()> {
    let dir = sandbox()?;
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("icons/128x128.png");
    let w = execute(
        &dir,
        "addWork",
        &json!({"kind":"Mangá","title":"Volume","path":src}),
        None,
    )?;
    let op = |p: Value| execute(&dir, "library", &p, None);
    let job = op(json!({"op":"next"}))?;
    let layout = json!({"width":200,"height":100,"bubbles":[
      {"box":[5,5,20,90],"text":"見","glyphs":[[5,5,20,20,0]],"confidence":0.66},
      {"box":[90,5,180,90],"text":"明日","glyphs":[]}]});
    let progress = json!({"op":"progress","work":w,"revision":job["revision"],"done":1,"total":2,"page":0,"layout":layout,"body":"見\n明日"});
    assert_eq!(op(progress.clone())?, true);
    let edit = json!({"work":w,"page":0,"index":0,"original":"見","value":"海"});
    let fixed = execute(&dir, "correctBubble", &edit, None)?;
    assert!(execute(&dir, "correctBubble", &edit, None).is_err());
    assert_eq!(fixed["bubbles"][0]["glyphs"], json!([]));
    assert_eq!(fixed["bubbles"][1], layout["bubbles"][1]);
    assert_eq!(op(progress)?, false);
    assert_eq!(execute(&dir, "pageLayout", &edit, None)?, fixed);
    let state = op(json!({"op":"load","work":w}))?;
    assert_eq!(state["pages"][0]["body"], "海\n明日");
    assert_eq!(state["pages"][0]["ready"], 1);
    Ok(())
}
#[test]
fn upgrades_library_v2_without_registering_a_second_file() -> Result<()> {
    let dir = sandbox()?;
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("icons/128x128.png");
    let w = execute(
        &dir,
        "addWork",
        &json!({"kind":"Mangá","title":"Volume","path":src}),
        None,
    )?;
    let c = data::open(&dir)?;
    c.execute_batch(
        "DROP TABLE page_layouts; PRAGMA user_version=2; UPDATE jobs SET state='done'",
    )?;
    c.execute(
        "INSERT INTO pages VALUES(?,0,'手紙')",
        [w.as_str().unwrap()],
    )?;
    drop(c);
    let c = data::open(&dir)?;
    assert_eq!(rows(&c, "SELECT count(*) n FROM files", [])?[0]["n"], 1);
    assert_eq!(
        rows(&c, "SELECT state FROM jobs", [])?[0]["state"],
        "queued"
    );
    assert_eq!(rows(&c, "SELECT body FROM pages", [])?[0]["body"], "手紙");
    Ok(())
}
#[test]
fn audio_publication_obeys_revision_and_does_not_touch_source() -> Result<()> {
    let dir = sandbox()?;
    let source = dir.join("voz.wav");
    std::fs::copy(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/fixtures/Umibe.wav"),
        &source,
    )?;
    let work = execute(
        &dir,
        "addWork",
        &json!({"kind":"Escuta","title":"Som","path":source}),
        None,
    )?;
    let op = |p: Value| execute(&dir, "library", &p, None);
    let first = op(json!({"op":"next"}))?;
    let publish = |r: &Value| {
        op(
            json!({"op":"speech","work":work,"revision":r,"srt":"1\n00:00:00,500 --> 00:00:02,000\n海"}),
        )
    };
    op(json!({"op":"retry","work":work}))?;
    let next = op(json!({"op":"next"}))?;
    assert_eq!(publish(&first["revision"])?, false);
    assert_eq!(publish(&next["revision"])?, true);
    assert!(!source.with_extension("srt").exists());
    let stored = op(json!({"op":"load","work":work}))?;
    assert!(stored["sub"].as_str().unwrap().contains("海"));
    Ok(())
}
#[test]
fn manual_alignment_wins_even_if_text_happens_to_match_generated_data() -> Result<()> {
    let root = sandbox()?;
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/fixtures/Umibe.txt");
    let w = execute(
        &root,
        "addWork",
        &json!({"kind":"Novel","title":"Libro","path":src}),
        None,
    )?;
    let op = |v: Value| execute(&root, "library", &v, None);
    let job = op(json!({"op":"next"}))?;
    let initial = json!([{"body":"海","s":1,"e":3}]);
    let req = json!({"op":"sync","work":w,"revision":job["revision"],"items":initial});
    assert_eq!(op(req.clone())?, true);
    execute(
        &root,
        "note",
        &json!({"work":w,"field":"sync","value":initial}),
        None,
    )?;
    assert_eq!(op(req)?, false);
    let new = op(json!({"op":"next"}))?;
    assert_eq!(
        op(json!({"op":"sync","work":w,"revision":new["revision"],"items":[]}))?,
        false
    );
    let items = execute(&root, "annotations", &json!({"work":w}), None)?;
    assert_eq!(items["items"][0]["value"], initial.to_string());
    Ok(())
}
#[test]
fn card_extras_survive_reopen_and_review_edits() -> Result<()> {
    let dir = sandbox()?;
    let mut db = data::open(&dir)?;
    let card = data::capture(&dir, &mut db, &capture())?["card"].clone();
    db.execute_batch("DROP TABLE card_extras; PRAGMA user_version=5;")?;
    db.execute(
        "INSERT INTO anki_notes VALUES('old',?,'context','Kiku',?)",
        params![
            card.as_str(),
            json!([["RelatedExpression", "海辺"]]).to_string()
        ],
    )?;
    drop(db);
    let mut db = data::open(&dir)?;
    assert_eq!(
        db.query_row("select related from card_extras", [], |r| r
            .get::<_, String>(0))?,
        "海辺"
    );
    data::modify(
        &mut db,
        &json!({"card":card,"memo":"Lembrar da viagem","related":"波、海岸"}),
    )?;
    data::modify(&mut db, &json!({"card":card,"mastery":"Dominado"}))?;
    let state = execute(&dir, "snapshot", &json!({}), None)?;
    assert_eq!(state["cards"][0]["related"], "波、海岸");
    assert_eq!(state["cards"][0]["memo"], "Lembrar da viagem");
    assert_eq!(state["cards"][0]["reps"], 0);
    assert_eq!(state["examples"].as_array().unwrap().len(), 1);
    Ok(())
}

#[test]
fn copy_survives_removed_original_and_keeps_distinct_namesakes() -> Result<()> {
    let root = sandbox()?;
    let mut c = data::open(&root)?;
    for (name, body) in [("one", "おはよう"), ("two", "こんにちは")] {
        let src = root.join(name).join("vol1.txt");
        std::fs::create_dir_all(src.parent().unwrap())?;
        std::fs::write(&src, body)?;
        let p = json!({"path":src,"kind":"Novel","title":name});
        let key = data::add_work(&mut c, &p)?;
        assert_eq!(key, data::add_work(&mut c, &p)?);
        std::fs::remove_file(&src)?;
        let (stored, _, _) = data::work(&c, key.as_str().unwrap())?;
        assert!(Path::new(&stored).starts_with(root.join("Biblioteca")));
        assert_eq!(std::fs::read_to_string(&stored)?, body);
    }
    library::scan(&mut c, 4000)?;
    assert_eq!(
        rows(
            &c,
            "SELECT COUNT(DISTINCT path) n FROM works WHERE path<>''",
            []
        )?[0]["n"],
        2
    );
    Ok(())
}

#[test]
fn archived_history_stays_on_disk_only() -> Result<()> {
    let root = sandbox()?;
    {
        let c = data::open(&root)?;
        c.execute_batch(
            "INSERT OR REPLACE INTO settings(key,value) VALUES
          ('exam-log','[{\"score\":4}]'), ('learn:cursor','g.1'),
          ('learn:weekly','180'), ('learn:deck:Meu','1'), ('learn:web:1','{}');",
        )?;
    }
    for op in ["practiceHistory", "pitchBank", "workbook"] {
        assert!(execute(&root, op, &json!({}), None).is_err());
    }
    let snap = execute(&root, "snapshot", &json!({}), None)?;
    assert!(snap.get("attempts").is_none());
    let keys: Vec<_> = snap["settings"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["key"].as_str().unwrap())
        .collect();
    for key in ["exam-log", "learn:cursor"] {
        assert!(!keys.contains(&key));
    }
    for key in ["learn:weekly", "learn:deck:Meu", "learn:web:1"] {
        assert!(keys.contains(&key));
    }
    {
        let c = data::open(&root)?;
        let log: String =
            c.query_row("SELECT value FROM settings WHERE key='exam-log'", [], |r| {
                r.get(0)
            })?;
        assert_eq!(serde_json::from_str::<Value>(&log)?[0]["score"], 4);
    }
    std::fs::remove_dir_all(root)?;
    Ok(())
}

#[test]
fn reversible_collection_and_batch_actions() -> Result<()> {
    let dir = sandbox()?;
    let mut db = data::open(&dir)?;
    let id = data::capture(&dir, &mut db, &capture())?["card"].clone();
    data::trash(&mut db, &json!({"ids":["fixture"],"restore":false}))?;
    data::batch(&mut db, &json!({"ids":[id],"op":"suspend"}))?;
    data::batch(&mut db, &json!({"ids":[id],"op":"addTag","value":"mar"}))?;
    assert!(
        data::batch(
            &mut db,
            &json!({"ids":[id,"inexistente"],"op":"move","value":"Outra"})
        )
        .is_err()
    );
    let s = execute(&dir, "snapshot", &json!({}), None)?;
    assert_eq!(s["works"], json!([]));
    assert_eq!(s["trash"][0]["id"], "fixture");
    assert_eq!(s["examples"][0]["work"], "fixture");
    assert_eq!(s["cards"][0]["suspended"], 1);
    assert_eq!(s["cards"][0]["labels"], "mar");
    assert_eq!(s["cards"][0]["deck"], "Imersão");
    data::trash(&mut db, &json!({"ids":["fixture"],"restore":true}))?;
    data::batch(&mut db, &json!({"ids":[id],"op":"resume"}))?;
    let s = execute(&dir, "snapshot", &json!({}), None)?;
    assert_eq!(s["works"][0]["id"], "fixture");
    assert_eq!(s["cards"][0]["suspended"], 0);
    Ok(())
}

#[test]
fn scoped_reset_and_immersion_metrics() -> Result<()> {
    let root = sandbox()?;
    let mut c = data::open(&root)?;
    let mut input = capture();
    let a = data::capture(&root, &mut c, &input)?;
    input["deck"] = json!("Outro");
    let b = data::capture(&root, &mut c, &input)?;
    for item in [&a, &b] {
        let v = review::grade(
            &mut c,
            &json!({"card":item["card"],"id":item["example"],"example":item["example"],"reps":0,"grade":3}),
        )?;
        assert!(v["stamp"].as_i64().unwrap() < v["due"].as_i64().unwrap());
        assert!(v["stability"].as_f64().unwrap() > 0.);
    }
    let card = required(&a, "card")?;
    c.execute("INSERT INTO offline_pack VALUES('p',?,0)", [card])?;
    c.execute("UPDATE cards SET mastery='estudando'", [])?;
    assert!(data::batch(&mut c, &json!({"op":"reset","ids":[card,"unknown"]})).is_err());
    assert_eq!(
        rows(&c, "SELECT * FROM reviews", [])?
            .as_array()
            .unwrap()
            .len(),
        2
    );
    data::batch(&mut c, &json!({"op":"reset","ids":[card]}))?;
    assert_eq!(rows(&c, "SELECT * FROM offline_pack", [])?, json!([]));
    assert_eq!(
        rows(&c, "SELECT * FROM review_examples", [])?
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        rows(
            &c,
            "SELECT reps,due,last_review,stability,difficulty,fast,mastery FROM cards WHERE id=?",
            [card]
        )?,
        json!([{"reps":0,"due":0,"last_review":0,"stability":null,"difficulty":null,"fast":null,"mastery":""}])
    );
    for n in [10, 25] {
        data::session(
            &mut c,
            &json!({"work":"fixture","id":"s","seconds":n,"pages":3,"chars":n*5,"listening":n-1}),
        )?;
    }
    data::session(
        &mut c,
        &json!({"work":"fixture","id":"s","seconds":22,"manual":true}),
    )?;
    let db = data::snapshot(&c, &dict::db(&root)?)?;
    assert_eq!(db["reviews"][0]["card"], b["card"]);
    assert_eq!(db["examples"].as_array().unwrap().len(), 2);
    assert_eq!(db["sessions"][0]["listening"], 22);
    assert_eq!(db["sessions"][0]["chars"], 125);
    assert_eq!(db["sessions"][0]["pages"], 3);
    Ok(())
}

#[test]
fn recycle_separates_cards_and_deck_trees() -> Result<()> {
    let root = sandbox()?;
    let mut c = data::open(&root)?;
    let d = dict::db(&root)?;
    let mut cards = vec![];
    for deck in ["A", "A::B", "A::B::C", "AB"] {
        let mut p = capture();
        p["deck"] = json!(deck);
        let id = data::capture(&root, &mut c, &p)?["card"].clone();
        review::grade(&mut c, &json!({"id":deck,"grade":3,"reps":0,"card":id}))?;
        cards.push(id);
    }
    learning::deck(&mut c, &json!({"name":"A::Vazio"}))?;
    recycle::change(&mut c, &json!({"op":"cards","ids":[cards[1]]}))?;
    assert!(recycle::change(&mut c, &json!({"op":"deck","deck":"A","count":3})).is_err());
    recycle::change(&mut c, &json!({"op":"deck","deck":"A","count":2}))?;
    let state = data::snapshot(&c, &d)?;
    for k in ["cards", "reviews", "examples"] {
        assert_eq!(state[k].as_array().unwrap().len(), 1);
    }
    assert_eq!(state["cards"][0]["deck"], "AB");
    assert!(
        review::grade(
            &mut c,
            &json!({"id":"bad","grade":3,"reps":1,"card":cards[0]})
        )
        .is_err()
    );
    let items = recycle::list(&c)?;
    assert_eq!(items.as_array().unwrap().len(), 2);
    let deck = items
        .as_array()
        .unwrap()
        .iter()
        .find(|x| x["kind"] == "deck")
        .unwrap();
    recycle::change(&mut c, &json!({"op":"restore","ids":[deck]}))?;
    let state = data::snapshot(&c, &d)?;
    assert_eq!(state["reviews"].as_array().unwrap().len(), 3);
    assert!(
        state["settings"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["key"] == "learn:deck:A::Vazio")
    );
    let rest = recycle::list(&c)?;
    recycle::change(&mut c, &json!({"op":"restore","ids":rest}))?;
    let state = data::snapshot(&c, &d)?;
    assert_eq!(state["cards"].as_array().unwrap().len(), 4);
    assert_eq!(state["reviews"].as_array().unwrap().len(), 4);
    assert_eq!(recycle::list(&c)?, json!([]));
    Ok(())
}

#[test]
fn japanese_names_preserve_sources_and_links() -> Result<()> {
    let root = sandbox()?;
    let mut c = data::open(&root)?;
    for (ext, k, title) in [
        ("mkv", "Vídeo", "フールナイト 第1話"),
        ("cbz", "Mangá", "作品 第1巻"),
        ("txt", "Novel", "作品 第2章"),
    ] {
        let src = root.join(format!("Fool.Night.S01E01.{ext}"));
        std::fs::write(&src, ext)?;
        if k == "Mangá" {
            std::fs::write(src.with_extension("mokuro"), "OCR")?;
        }
        if k == "Vídeo" {
            std::fs::write(src.with_extension("ja.srt"), "Legenda")?;
        }
        let p = json!({"title":"Arquivo","kind":k,"path":src});
        let id = data::add_work(&mut c, &p)?;
        let old = data::work(&c, id.as_str().unwrap())?.0;
        let request = json!({
            "work":id, "op":"save", "local":{"title":"Fool Night","episode":1,"kind":k},
            "state":"manual", "result":{"title":"作品","key":"teste","kind":k}, "copyTitle":title
        });
        if matches!(k, "Mangá" | "Novel") {
            let mut wrong = request.clone();
            wrong["result"]["kind"] = json!(if k == "Novel" { "Mangá" } else { "Novel" });
            assert!(catalog::identify(&root, &mut c, &wrong, None).is_err());
            assert_eq!(data::work(&c, id.as_str().unwrap())?.0, old);
        }
        catalog::identify(&root, &mut c, &request, None)?;
        let (path, _, side) = data::work(&c, id.as_str().unwrap())?;
        assert!(path.ends_with(&format!("{title}.{ext}")));
        assert!(src.exists() && Path::new(&path).exists() && !Path::new(&old).exists());
        assert_eq!(std::fs::read_to_string(&path)?, ext);
        if k == "Vídeo" {
            assert_eq!(std::fs::read_to_string(side)?, "Legenda");
        }
        if k == "Mangá" {
            assert!(Path::new(&path).with_extension("mokuro").exists());
        }
        assert_eq!(id, data::add_work(&mut c, &p)?);
        assert_eq!(data::work(&c, id.as_str().unwrap())?.0, path);
    }
    Ok(())
}

#[test]
fn nagi_roundtrip_and_mobile() -> Result<()> {
    let root = sandbox()?;
    let mut c = data::open(&root)?;
    let mut p = capture();
    p["deck"] = json!("Estudo::N1");
    let saved = data::capture(&root, &mut c, &p)?;
    let card = required(&saved, "card")?;
    let image = root.join("media/test.jpg");
    std::fs::write(&image, [255u8, 216, 255, 1])?;
    c.execute(
        "UPDATE examples SET image=? WHERE card=?",
        params![image.to_string_lossy(), card],
    )?;
    review::grade(
        &mut c,
        &json!({"id":"r","card":card,"example":saved["example"],"grade":3,"reps":0}),
    )?;
    data::session(
        &mut c,
        &json!({"id":"ss","work":"fixture","seconds":28,"chars":75}),
    )?;
    p["deck"] = json!("Outro");
    data::capture(&root, &mut c, &p)?;
    dict::db(&root)?.execute(
        "INSERT INTO terms VALUES('海','うみ','mar','Teste','x',1,'term')",
        [],
    )?;
    let path = root.join("x.nagi");
    let summary = bundle::write(
        &root,
        &c,
        &json!({"deck":"Estudo","works":[],"media":true,"progress":true,"dictionary":true}),
        &path,
    )?;
    assert_eq!(summary["cards"], 1);
    let next = root.join("new");
    let mut dest = data::open(&next)?;
    for _ in 0..2 {
        bundle::read(&next, &mut dest, &path, false)?;
    }
    let state = data::snapshot(&dest, &dict::db(&next)?)?;
    assert_eq!(state["cards"].as_array().unwrap().len(), 1);
    assert_eq!(state["cards"][0]["reps"], 1);
    assert_eq!(state["reviews"].as_array().unwrap().len(), 1);
    assert_eq!(state["sessions"][0]["seconds"], 28);
    assert!(Path::new(text(&state["examples"][0], "image")).starts_with(&next));
    assert_eq!(
        std::fs::read(text(&state["examples"][0], "image"))?,
        [255u8, 216, 255, 1]
    );
    Ok(())
}

#[test]
fn android_pairing_loopback() -> Result<()> {
    let Some(java) = std::env::var_os("NAGI_TEST_JAVA") else {
        return Ok(());
    };
    let root = sandbox()?;
    let mut c = data::open(&root)?;
    c.execute("INSERT INTO cards(id,sense,term,reading,definition,source,created,word_audio,word_synth,deck,kind) VALUES('c1','s','犬','いぬ','cachorro','Teste',1,'',0,'Teste','term')",[])?;
    let classes = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join(".tools/android/test");
    for op in ["send", "receive", "receive"] {
        let v = handoff::run(
            &root,
            &mut c,
            &json!({"op":op,"loopback":true,"deck":"*","works":[]}),
        )?;
        let result = std::process::Command::new(&java)
            .arg("-cp")
            .arg(&classes)
            .arg("local.nagi.immersao.TestPairing")
            .arg(format!("{} {}", text(&v, "address"), text(&v, "code")))
            .arg(op)
            .status()?;
        let ticket = handoff::run(&root, &mut c, &json!({"op":"status","id":v["id"]}))?;
        assert_eq!(ticket["state"], "done", "{ticket}");
        assert!(result.success());
    }
    assert_eq!(
        c.query_row("SELECT count(*) FROM sessions WHERE id='abc'", [], |r| r
            .get::<_, i64>(0))?,
        1
    );
    assert_eq!(
        c.query_row("SELECT reps FROM cards WHERE id='c1'", [], |r| r
            .get::<_, i64>(0))?,
        1
    );
    Ok(())
}

#[test]
fn organized_media_keep_attachments_and_namesakes() -> Result<()> {
    let dir=sandbox()?;
    let mut db=data::open(&dir)?;
    for n in 1..=2 {
        let path=dir.join(format!("clip{n}.mkv"));
        let subs=path.with_extension("ja.srt");
        std::fs::write(&path,[n as u8])?;
        std::fs::write(&subs,format!("legenda {n}"))?;
        let item=data::add_work(&mut db,&json!({"path":path,"kind":"Vídeo","title":"海 第1話"}))?;
        let key=item.as_str().unwrap();
        let (local,_,sub)=data::work(&db,key)?;
        let folder=dir.join("Biblioteca").join("Animes e vídeos").join("海");
        assert!(Path::new(&local).starts_with(&folder));
        assert!(Path::new(&sub).starts_with(&folder));
        assert_eq!(std::fs::read_to_string(&sub)?,format!("legenda {n}"));
        assert!(path.exists() && subs.exists());
        assert_eq!(std::fs::read(&local)?,[n as u8]);
    }
    let legacy=dir.join("Biblioteca/0123456789abcdef01234567");
    std::fs::create_dir(&legacy)?;
    let book=legacy.join("vol.zip");
    std::fs::write(&book,b"old manga")?;
    db.execute("INSERT INTO works(id,title,kind,path,position,changed) VALUES('old','海 第1巻','Mangá',?,18,1)",[book.to_string_lossy()])?;
    library::managed::organize(&mut db)?;
    let owned=data::work(&db,"old")?.0;
    assert_eq!(Path::new(&owned),dir.join("Biblioteca/Mangás/海/海 第1巻.zip"));
    assert_eq!(std::fs::read(&owned)?,b"old manga");
    assert_eq!(library::managed::organize(&mut db)?,0);
    Ok(())
}

#[test]
fn multiple_captions_edit_and_schedule_are_transactional() -> Result<()> {
    let root=sandbox()?;
    let mut db=data::open(&root)?;
    let item=data::capture(&root,&mut db,&capture())?;
    let card=required(&item,"card")?;
    let mut p=json!({"card":card,"source":"辞書","exampleEdits":[{"id":item["example"],
        "sentence":"海🌸海です","target":"海","offset16":3,"translation":"Mar"}]});
    data::modify(&mut db,&p)?;
    p["source"]=json!("Não gravar");
    p["exampleEdits"][0]["offset16"]=json!(1);
    assert!(data::modify(&mut db,&p).is_err());
    let state=data::snapshot(&db,&dict::db(&root)?)?;
    assert_eq!(state["cards"][0]["source"],"辞書");
    assert_eq!(state["examples"][0]["offset16"],3);
    assert_eq!(state["examples"][0]["translation"],"Mar");
    db.execute("INSERT OR REPLACE INTO settings VALUES('review.schedule',?)",
        [json!({"retention":93,"maximum":1,"retry":8}).to_string()])?;
    let next=review::next(&db,card,stamp())?;
    assert_eq!(next[0]["delay"],480_000);
    assert_eq!(next[1]["delay"],86_400_000);
    Ok(())
}

#[test]
fn deck_timing_applies_only_to_new_answers() -> Result<()> {
    let root = sandbox()?;
    let mut db = data::open(&root)?;
    let item = data::capture(&root, &mut db, &capture())?;
    let card = required(&item, "card")?;
    let custom = json!({"retention":95,"retry":12,"maximum":1});
    let prev = review::preview(&db, card, stamp(), &custom)?;
    assert_eq!(prev[0]["delay"], 720_000);
    assert_eq!(prev[1]["delay"], 86_400_000);
    assert_eq!(review::next(&db, card, stamp())?[0]["delay"], 60_000);
    let result = review::grade(&mut db, &json!({
        "id":"one","card":card,"timing":custom,"reps":0,"grade":1
    }))?;
    let due = result["due"].as_i64().unwrap();
    assert_eq!(due-result["stamp"].as_i64().unwrap(), 720_000);
    review::replay(&db, card)?;
    assert_eq!(db.query_row("SELECT due FROM cards WHERE id=?", [card], |r| r.get::<_,i64>(0))?, due);
    Ok(())
}

#[test]
fn four_grades_replay_when_binary_is_restored() -> Result<()> {
    let root=sandbox()?;
    let mut db=data::open(&root)?;
    let item=data::capture(&root,&mut db,&capture())?;
    let card=required(&item,"card")?;
    db.execute("INSERT OR REPLACE INTO settings VALUES('review.schedule',?)",
        [json!({"four":true}).to_string()])?;
    let opts=review::next(&db,card,stamp())?;
    assert_eq!(opts.as_array().unwrap().len(),4);
    for (i,grade) in [2,4].into_iter().enumerate(){
        let saved=review::grade(&mut db,&json!({"id":format!("grade-{i}"),"grade":grade,"reps":i,"card":card}))?;
        assert_eq!(saved["grade"],grade);
    }
    db.execute("DELETE FROM settings WHERE key='review.schedule'",[])?;
    review::replay(&db,card)?;
    assert_eq!(db.query_row("SELECT reps FROM cards WHERE id=?",[card],|r|r.get::<_,i64>(0))?,2);
    assert_eq!(review::next(&db,card,stamp())?.as_array().unwrap().len(),2);
    Ok(())
}

#[test]
fn recycle_checks_current_membership_and_preserves_other_cards_and_sources() -> Result<()> {
    let root=sandbox()?;
    let mut c=data::open(&root)?;
    let mut original=capture();
    let first=data::capture(&root,&mut c,&original)?;
    original["deck"]=json!("Imersão::B");
    let second=data::capture(&root,&mut c,&original)?;
    let sound=root.join("media").join(format!("{}.wav",uuid::Uuid::new_v4()));
    std::fs::write(&sound,b"shared")?;
    c.execute("UPDATE cards SET word_audio=?",[sound.to_string_lossy()])?;
    review::grade(&mut c,&json!({"id":"before","card":second["card"],"reps":0,"grade":3,"example":second["example"]}))?;
    recycle::change(&mut c,&json!({"op":"deck","deck":"Imersão","count":2}))?;
    let bin=recycle::all(&c)?;
    let find=|id:&Value|bin.as_array().unwrap().iter().find(|r|r["id"]==*id).unwrap().clone();
    let item=find(&first["card"]);
    let stale=bin.as_array().unwrap().iter().find(|r|r["kind"]=="deck").unwrap().clone();
    recycle::apply(&mut c,&root,&json!({"op":"restore","items":[item]}))?;
    let purge=|items:Value|json!({"op":"purge","confirmed":true,"items":items});
    assert!(recycle::apply(&mut c,&root,&purge(json!([stale]))).is_err());
    assert!(recycle::apply(&mut c,&root,&purge(json!([find(&second["card"]),item]))).is_err());
    let deck=recycle::all(&c)?.as_array().unwrap().iter().find(|r|r["kind"]=="deck").unwrap().clone();
    assert_eq!(deck["amount"],1);
    assert!(recycle::apply(&mut c,&root,&json!({"op":"purge","items":[deck]})).is_err());
    recycle::apply(&mut c,&root,&purge(json!([deck])))?;
    assert!(sound.is_file());
    data::trash(&mut c,&json!({"ids":["fixture"],"restore":false}))?;
    let works=recycle::all(&c)?;
    assert_eq!(works[0]["kind"],"work");
    recycle::apply(&mut c,&root,&json!({"op":"restore","items":works}))?;
    assert_eq!(recycle::all(&c)?,json!([]));
    data::trash(&mut c,&json!({"ids":["fixture"],"restore":false}))?;
    let items=recycle::all(&c)?;
    recycle::apply(&mut c,&root,&purge(items))?;
    let state=data::snapshot(&c,&dict::db(&root)?)?;
    assert_eq!(state["cards"][0]["id"],first["card"]);
    assert_eq!(state["examples"].as_array().unwrap().len(),1);
    assert_eq!(state["reviews"],json!([]));
    assert_eq!(state["trash"],json!([]));
    assert_eq!(state["works"],json!([]));
    assert!(sound.is_file());
    assert!(!c.prepare("PRAGMA foreign_key_check")?.exists([])?);
    Ok(())
}

#[test]
fn delete_managed_work_never_deletes_the_original() -> Result<()> {
    let root=sandbox()?;
    let mut db=data::open(&root)?;
    let path=root.join("original.txt");
    std::fs::write(&path,"海を見た。")?;
    let key=data::add_work(&mut db,&json!({"path":path,"title":"海","kind":"Novel"}))?;
    let copy=data::work(&db,key.as_str().unwrap())?.0;
    data::trash(&mut db,&json!({"ids":[key],"restore":false}))?;
    let items=recycle::all(&db)?;
    recycle::apply(&mut db,&root,&json!({"op":"purge","confirmed":true,"items":items}))?;
    assert!(path.exists());
    assert!(!Path::new(&copy).exists());
    assert_eq!(recycle::all(&db)?,json!([]));
    Ok(())
}

#[test]
fn organized_cards_rename_move_export_and_keep_shared_media() -> Result<()> {
    let root=sandbox()?;
    let mut db=data::open(&root)?;
    let mut original=capture();
    original["image"]=json!("data:image/jpeg;base64,/9j/AA==");
    original["deck"]=json!("JLPT::N1");
    let one=data::capture(&root,&mut db,&original)?;
    let first=required(&one,"card")?;
    let image=|db:&Connection,id:&str| ->Result<PathBuf> {
        Ok(PathBuf::from(db.query_row("SELECT image FROM examples WHERE card=?",[id],|r|r.get::<_,String>(0))?))
    };
    let pic=image(&db,first)?;
    let media=root.join("media");
    assert_eq!(pic.parent().unwrap(),media.join("Cartões").join("JLPT").join("N1"));
    assert_eq!(pic.file_name().unwrap(),"海 (うみ) - Imagem 01.jpg");
    assert!(pic.is_file());
    let sound=media.join(format!("anki-{}.wav","a".repeat(64)));
    std::fs::write(&sound,b"wav")?;
    original["deck"]=json!("Outros");
    let two=data::capture(&root,&mut db,&original)?;
    let second=required(&two,"card")?;
    db.execute("UPDATE cards SET word_audio=?",[sound.to_string_lossy()])?;
    db.execute("INSERT INTO anki_notes VALUES('n',?,'sentence','test','[]')",[first])?;
    db.execute("INSERT INTO anki_media VALUES('n','audio',?,'audio')",[sound.to_string_lossy()])?;
    learning::deck(&mut db,&json!({"old":"JLPT","name":"Prova"}))?;
    let moved=image(&db,first)?;
    assert!(moved.starts_with(media.join("Cartões").join("Prova").join("N1")));
    assert!(!pic.exists());
    assert!(sound.is_file());
    assert!(db.prepare("SELECT 1 FROM cards c JOIN anki_notes n ON n.card=c.id JOIN anki_media m ON m.guid=n.guid WHERE c.word_audio=m.path")?.exists([])?);
    data::batch(&mut db,&json!({"op":"move","value":"CON::海?","ids":[second]}))?;
    assert!(!sound.exists());
    assert!(image(&db,second)?.starts_with(media.join("Cartões").join("_CON").join("海")));
    data::modify(&mut db,&json!({"card":first,"term":"../空:*","reading":"そら"}))?;
    let final_pic=image(&db,first)?;
    assert!(final_pic.is_file() && !moved.is_file());
    assert!(final_pic.to_string_lossy().contains("空 (そら)"));
    assert_eq!(card_media::finish(db.transaction()?,None)?,0);
    let stored=data::backup(&db,&root,&root)?;
    let backup=Path::new(stored.as_str().unwrap()).join(final_pic.strip_prefix(&root)?);
    assert_eq!(std::fs::read(&backup)?,std::fs::read(&final_pic)?);
    assert!(card_media::relative(&root,&media.join("..").join("study.sqlite")).is_err());
    let extra=media.join(format!("anki-{}.webp","b".repeat(64)));
    std::fs::write(&extra,b"not referenced")?;
    assert_eq!(card_media::separate_unused(&root,&mut db)?,1);
    assert_eq!(card_media::separate_unused(&root,&mut db)?,0);
    assert!(media.join("Sem vínculo/Anki/Imagens/Imagem 001.webp").is_file());
    assert!(final_pic.is_file());
    Ok(())
}

#[test]
fn failed_organization_rolls_back_paths_and_does_not_replace_files() -> Result<()> {
    let root=sandbox()?;
    let mut db=data::open(&root)?;
    let row=data::capture(&root,&mut db,&capture())?;
    let loose=root.join("media").join(format!("{}.wav",uuid::Uuid::new_v4()));
    std::fs::write(&loose,b"test")?;
    db.execute("UPDATE cards SET word_audio=?",[loose.to_string_lossy()])?;
    db.execute_batch("CREATE TRIGGER stop_move BEFORE UPDATE OF word_audio ON cards BEGIN SELECT RAISE(ABORT,'fixture'); END;")?;
    assert!(data::batch(&mut db,&json!({"op":"move","value":"Beta","ids":[row["card"]]})).is_err());
    assert_eq!(db.query_row("SELECT deck FROM cards",[],|r|r.get::<_,String>(0))?,"Imersão");
    assert_eq!(std::fs::read(&loose)?,b"test");
    db.execute_batch("DROP TRIGGER stop_move;")?;
    assert_eq!(card_media::finish(db.transaction()?,None)?,1);
    let file=PathBuf::from(db.query_row("SELECT word_audio FROM cards",[],|r|r.get::<_,String>(0))?);
    assert!(!loose.exists());
    assert_eq!(std::fs::read(&file)?,b"test");
    let next=file.with_file_name("海 (うみ) - Pronúncia (2).wav");
    std::fs::write(&loose,b"updated")?;
    db.execute("UPDATE cards SET word_audio=?",[loose.to_string_lossy()])?;
    card_media::finish(db.transaction()?,None)?;
    assert_eq!(std::fs::read(&file)?,b"test");
    assert_eq!(std::fs::read(&next)?,b"updated");
    Ok(())
}

#[test]
fn mixed_batch_preserves_origins_and_trash() -> anyhow::Result<()> {
    let root = sandbox()?;
    let mut db = data::open(&root)?;
    let dir = root.join("serie");
    std::fs::create_dir_all(dir.join("livros"))?;
    for name in ["01.mkv", "01.ja.srt", "02.mp3", "livros/03.cbz", "livros/04.txt", "capa.png"] {
        std::fs::write(dir.join(name), name)?;
    }
    let profile = root.join("dados");
    std::fs::create_dir_all(&profile)?;
    let list = library::action(&profile, &mut db, &json!({"op":"importPaths", "folder":dir}), None)?;
    assert_eq!(list.as_array().unwrap().len(), 4);
    for (name,kind) in [("01.mkv","Vídeo"),("02.mp3","Escuta"),("livros/03.cbz","Mangá"),("livros/04.txt","Novel")] {
        let src = dir.join(name);
        let mut p = json!({"path":src,"title":name,"kind":kind,"skipExisting":true});
        let key = data::add_work(&mut db, &p)?;
        assert!(key.is_string());
        let setting = format!("trash:{}", key.as_str().unwrap());
        db.execute("INSERT INTO settings(key,value) VALUES(?,'1')", [&setting])?;
        assert!(data::add_work(&mut db, &p)?.is_null());
        let other = src.with_file_name(format!("extra.{}", src.extension().unwrap().to_string_lossy()));
        std::fs::copy(&src, &other)?;
        p["path"] = json!(other);
        assert!(data::add_work(&mut db, &p)?.is_null());
        assert_eq!(db.query_row("SELECT value FROM settings WHERE key=?", [&setting], |r| r.get::<_,String>(0))?, "1");
        assert!(src.exists());
    }
    assert_eq!(db.query_row("SELECT count(*) FROM works WHERE id <> 'fixture'", [], |r| r.get::<_,i64>(0))?, 4);
    Ok(())
}

#[test]
fn recovers_full_width_volumes_in_reverse_order_without_moving_progress() -> Result<()> {
    let root = sandbox()?;
    let mut db = data::open(&root)?;
    for (n,digit) in ["１","２","３","４","５"].iter().enumerate().rev() {
        let src = root.join(format!("メダリスト（{digit}） [abcdef01].cbz"));
        std::fs::write(&src, digit.as_bytes())?;
        let key = data::add_work(&mut db, &json!({"path":src,"kind":"Mangá","title":"メダリスト","progress":digit}))?;
        let key = key.as_str().unwrap();
        assert_eq!(db.query_row("SELECT number FROM parts WHERE work=?", [key], |r|r.get::<_,i64>(0))?, n as i64+1);
        db.execute("UPDATE parts SET number=NULL WHERE work=?", [key])?;
        db.execute("INSERT INTO identifications(work,local,state,suggestions) VALUES(?,'{}','matched','[]')", [key])?;
    }
    for expected in [5,0] {
        assert_eq!(library::action(&root,&mut db,&json!({"op":"reset"}),None)?,json!(expected));
    }
    let order: String = db.query_row("SELECT group_concat(progress,'') FROM
        (SELECT progress FROM works w JOIN parts p ON w.id=p.work JOIN identifications i ON i.work=w.id
        WHERE p.number=json_extract(i.local,'$.volume') ORDER BY p.number)",[],|r|r.get(0))?;
    assert_eq!(order,"１２３４５");
    Ok(())
}

#[test]
fn audio_keeps_existing_tracks_and_rich_text_keeps_plain_search() -> Result<()> {
    let root = sandbox()?;
    let mut db = data::open(&root)?;
    let row=data::capture(&root,&mut db,&capture())?;
    let id=row["card"].as_str().unwrap();
    let example=row["example"].as_str().unwrap();
    let style=r#"[["b","",["海"]]]"#;
    data::modify(&mut db,&json!({"card":id,"definition":"海","definitionRich":style,"memo":"oceano"}))?;
    let saved:(String,String)=db.query_row("SELECT cards.definition,card_format.definition FROM cards JOIN card_format ON id=card WHERE id=?",[id],|r|Ok((r.get(0)?,r.get(1)?)))?;
    assert_eq!(saved,("海".into(),style.into()));
    let voice=root.join("media/voice.wav");
    std::fs::write(&voice,b"RIFF fixture")?;
    db.execute("UPDATE examples SET voice=? WHERE id=?",params![voice.to_string_lossy(),example])?;
    assert_eq!(card_media::add_audio(&root,&mut db,&json!({"card":id,"example":example}))?,json!("kept"));
    db.execute("UPDATE examples SET synth=1 WHERE id=?",[example])?;
    db.execute("INSERT INTO generated_voice VALUES(?,3)",[example])?;
    db.execute("UPDATE examples SET sentence='海だ。' WHERE id=?",[example])?;
    assert!(db.query_row("SELECT voice='' FROM examples WHERE id=?",[example],|r|r.get::<_,bool>(0))?);
    Ok(())
}

#[test]
fn jlpt_grammar_keeps_reference_for_complete_dictionary_article() -> Result<()> {
    let root = sandbox()?;
    let text = format!("【JLPT N1】\n[意味]\n{}\n[例文]\n仕事のかたわら、本を書く。", "あ".repeat(600));
    dict::db(&root)?.execute(
        "INSERT INTO terms VALUES('かたわら','かたわら',?1,'テスト','g-full',1,'grammar')",
        [&text],
    )?;
    let index = execute(&root, "jlpt", &json!({}), None)?;
    let item = &index["grammar"][0];
    assert_eq!(item["definition"].as_str().unwrap().chars().count(), 520);
    assert_eq!(item["more"], "g-full");
    let result = execute(&root, "lookup", &json!({"query":item["term"],"prefix":false}), None)?;
    assert_eq!(result[0]["ref"], item["more"]);
    assert_eq!(result[0]["definition"], text);
    Ok(())
}

fn decoded_voice(path:&str)->Result<Vec<u8>> {
    let result=media::cmd("ffmpeg").args(["-v","error","-i",path,"-ac","1","-ar","24000","-f","s16le","pipe:1"]).output()?;
    assert!(result.status.success());
    Ok(result.stdout)
}

#[test]
fn narrated_novel_keeps_line_index_and_extracts_continuous_audio() -> Result<()> {
    if media::cmd("ffmpeg").arg("-version").output().is_err() {
        return Ok(());
    }
    let root = sandbox()?;
    let mut c = data::open(&root)?;
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/fixtures/Umibe.wav");
    let original = std::fs::read(&file)?;
    c.execute("INSERT INTO narration(work,path) VALUES('fixture',?)", [file.to_string_lossy().as_ref()])?;
    let mut input = capture();
    input["pos"] = json!(42);
    input["audioStart"] = json!(0.3);
    input["end"] = json!(1.1);
    let row = data::capture(&root, &mut c, &input)?;
    let (pos,path):(f64,String) = c.query_row("SELECT pos,voice FROM examples WHERE id=?",
        [required(&row, "example")?],|r| Ok((r.get(0)?,r.get(1)?)))?;
    assert_eq!(pos,42.);
    assert!(path.ends_with(".m4a"));
    let sound = decoded_voice(&path)?;
    assert!(std::fs::metadata(&path)?.len() < sound.len() as u64 / 2);
    // 800 ms of speech, 280 ms of context, 150 ms for device start/stop.
    assert!((sound.len() as f64/48000. - 1.23).abs() < 0.024);
    let manual = speech::extract(&root,&file,0.3,1.1,0,true)?;
    assert!((decoded_voice(&manual)?.len() as f64/48000. - 0.95).abs() < 0.024);
    assert_eq!(original,std::fs::read(file)?);
    let id=required(&row,"example")?;
    let (card,sentence,target,offset):(String,String,String,i64)=c.query_row(
        "SELECT card,sentence,target,offset16 FROM examples WHERE id=?",[id],
        |r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?)))?;
    let active=|c:&Connection| c.query_row("SELECT voice FROM examples WHERE id=?",[id],|r|r.get::<_,String>(0));
    let preview=speech::variant(&root,&c,id)?;
    assert_eq!(active(&c)?,path);
    assert_eq!(speech::variant(&root,&c,id)?,preview);
    let change=|mode:&str| json!({"card":card,"reading":"てすと","exampleEdits":[{
        "id":id,"sentence":sentence,"target":target,"offset16":offset,"voiceMode":mode}]});
    data::modify(&mut c,&change("enhanced"))?;
    assert_ne!(active(&c)?,path);
    assert!(decoded_voice(&active(&c)?)?.len().abs_diff(sound.len()) < 2400);
    assert!(data::modify(&mut c,&change("enhanced")).is_err());
    assert_eq!(speech::variant(&root,&c,id)?["mode"],"original");
    data::modify(&mut c,&change("original"))?;
    assert_eq!(decoded_voice(&active(&c)?)?,sound);
    Ok(())
}

#[test]
fn joined_clip_survives_rollback_replay_and_checks_track() -> Result<()> {
    if media::cmd("ffmpeg").arg("-version").output().is_err() { return Ok(()); }
    let root = sandbox()?;
    let mut c = data::open(&root)?;
    let file = root.join("tracks.mkv");
    assert!(media::cmd("ffmpeg").args(["-v","error","-f","lavfi","-i","sine=frequency=440:duration=18",
        "-f","lavfi","-i","sine=frequency=880:duration=18","-map","0:a","-map","1:a","-c:a","pcm_s16le"])
        .arg(&file).status()?.success());
    c.execute("UPDATE works SET kind='Escuta',path=? WHERE id='fixture'", [file.to_string_lossy().as_ref()])?;
    c.execute("INSERT INTO files(id,work,digest,signature) VALUES('file','fixture','test',?)",[library::signature(&file)?])?;
    let mut p=capture();
    p["captureId"]=json!(uuid::Uuid::new_v4().to_string());
    p["fileRevision"]=json!("test");
    p["audio"]=json!(1);
    p["pos"]=json!(10.3);
    p["end"]=json!(16.9);
    p["cue"]=json!({"s":10.,"e":16.,"body":"🌊海に行く。","before":"","after":""});
    p["clip"]=json!({"first":2,"lines":[{"s":10.,"e":12.,"body":"🌊"},{"s":12.,"e":14.,"body":"海に"},{"s":14.,"e":16.,"body":"行く。"}],"track":1,"subtitle":"auto","delay":0.5,"lead":0.2,"tail":0.4,"start":10.3,"end":16.9,"duration":18.});
    let preview=data::example_audio(&root,&c,&p)?;
    assert!(preview.as_str().is_some_and(|s|s.starts_with("data:audio/") && s.len()>100));
    assert!(std::fs::read_dir(root.join("media"))?.next().is_none());
    assert!(!c.prepare("SELECT 1 FROM examples")?.exists([])?);
    c.execute_batch("CREATE TEMP TRIGGER interrupt_capture BEFORE INSERT ON capture_receipts BEGIN SELECT RAISE(ABORT,'simulated failure'); END;")?;
    assert!(data::capture(&root,&mut c,&p).is_err());
    assert!(!c.prepare("SELECT 1 FROM examples")?.exists([])?);
    assert!(std::fs::read_dir(root.join("media"))?.next().is_none());
    c.execute_batch("DROP TRIGGER interrupt_capture;")?;
    let row=data::capture(&root,&mut c,&p)?;
    let mut restore=p.clone();
    restore["card"]=row["card"].clone();
    restore["example"]=row["example"].clone();
    assert!(data::recover_audio(&root,&mut c,&restore).is_err());
    c.execute("UPDATE examples SET voice=''",[])?;
    let mut stale=restore.clone();
    stale["sentence"]=json!("変更された文");
    assert!(data::recover_audio(&root,&mut c,&stale).is_err());
    data::recover_audio(&root,&mut c,&restore)?;
    assert!(data::recover_audio(&root,&mut c,&restore).is_err());
    let path:String=c.query_row("SELECT voice FROM examples",[],|r|r.get(0))?;
    let sound=decoded_voice(&path)?;
    assert!((sound.len() as f64 / 48000. - 6.75).abs() < 0.024);
    let samples:Vec<_>=sound[48000..96000].chunks_exact(2).map(|b|i16::from_le_bytes([b[0],b[1]])).collect();
    let hz=samples.windows(2).filter(|p|p[0]<0 && p[1]>=0).count();
    assert!((875..=885).contains(&hz),"{hz} Hz");
    drop(c);
    let mut c=data::open(&root)?;
    let again=data::capture(&root,&mut c,&p)?;
    assert_eq!(again["replayed"],true);
    assert_eq!(again["example"],row["example"]);
    assert_eq!(c.query_row("SELECT count(*) FROM examples",[],|r|r.get::<_,i32>(0))?,1);
    let origin=crate::capture::details(&c,&json!({"example":row["example"]}))?;
    assert_eq!(origin["lines"],p["clip"]["lines"]);
    p["definition"]=json!("praia");
    assert!(data::capture(&root,&mut c,&p).is_err());
    p["captureId"]=json!(uuid::Uuid::new_v4().to_string());
    p["clip"]["end"]=json!(16.);
    assert!(data::capture(&root,&mut c,&p).is_err());
    p["clip"]["end"]=json!(16.9);
    p["fileRevision"]=json!("other");
    assert!(data::capture(&root,&mut c,&p).is_err());
    Ok(())
}

#[test]
fn existing_deck_files_and_covers_migrate_together() -> Result<()> {
    let root=sandbox()?;
    let mut db=data::open(&root)?;
    let row=data::capture(&root,&mut db,&capture())?;
    let media=root.join("media");
    let folder=media.join("Cartões/Imersão");
    let legacy=folder.join("海 (うみ)");
    std::fs::create_dir_all(&legacy)?;
    let original=legacy.join("海 (うみ) - Frase 01.m4a");
    let enhanced=media.join(format!("{}.m4a",uuid::Uuid::new_v4()));
    let cover=media.join(format!("cover-{}.jpg","e".repeat(64)));
    let collision=folder.join(original.file_name().unwrap());
    for (path,data) in [(&original,"original"),(&enhanced,"enhanced"),(&cover,"cover"),(&collision,"other")]{
        std::fs::write(path,data)?;
    }
    db.execute("UPDATE examples SET voice=?",[original.to_string_lossy()])?;
    db.execute("INSERT INTO voice_variants VALUES(?,?,?)", params![required(&row,"example")?,original.to_string_lossy(),enhanced.to_string_lossy()])?;
    db.execute("UPDATE works SET cover=?",[cover.to_string_lossy()])?;
    let old_voice=media.join(format!("native-{}.opus","a".repeat(64)));
    std::fs::write(&old_voice,"preview")?;
    std::fs::write(media.join("pessoal.opus"),"untouched")?;
    card_media::migrate(&root,&mut db)?;
    card_media::migrate(&root,&mut db)?;
    assert_eq!(std::fs::read_to_string(media.join("Sem vínculo/Áudio/Pronúncia 001.opus"))?,"preview");
    assert_eq!(std::fs::read_to_string(media.join("pessoal.opus"))?,"untouched");
    let (a,b):(String,String)=db.query_row("SELECT original,enhanced FROM voice_variants JOIN examples ON examples.id=example WHERE voice=original",[],|r|Ok((r.get(0)?,r.get(1)?)))?;
    assert_eq!(Path::new(&a).parent(),Some(folder.as_path()));
    assert_eq!(Path::new(&b).parent(),Some(folder.as_path()));
    assert_eq!(std::fs::read_to_string(a)?,"original");
    assert_eq!(std::fs::read_to_string(b)?,"enhanced");
    assert_eq!(std::fs::read_to_string(collision)?,"other");
    assert!(!legacy.exists() && !enhanced.exists() && !cover.exists());
    let art:String=db.query_row("SELECT cover FROM works LIMIT 1",[],|r|r.get(0))?;
    assert_eq!(Path::new(&art).parent(),Some(media.join("Capas").as_path()));
    assert_eq!(std::fs::read_to_string(art)?,"cover");
    assert_eq!(card_media::finish(db.transaction()?,None)?,0);
    Ok(())
}

#[test]
fn collection_v2_release_reconnect_and_protect_external_files() -> Result<()> {
    let root=sandbox()?;
    let mut c=data::open(&root)?;
    let src=root.join("episode.mkv");
    std::fs::write(&src,b"sample")?;
    let p=json!({"title":"空 第1話","kind":"Vídeo","path":src,"skipExisting":true});
    let id=data::add_work(&mut c,&p)?;
    let key=id.as_str().unwrap();
    let copy=data::work(&c,key)?.0;
    assert_ne!(Path::new(&copy),src);
    data::session(&mut c,&json!({"id":"first","work":key,"position":60,"seconds":60}))?;
    library::managed::release(&mut c,key)?;
    assert!(src.exists() && !Path::new(&copy).exists());
    assert_eq!(data::add_work(&mut c,&p)?,id);
    assert!(Path::new(&data::work(&c,key)?.0).exists());
    assert_eq!(c.query_row("SELECT position FROM works WHERE id=?",[key],|r|r.get::<_,f64>(0))?,60.);
    c.execute("UPDATE works SET path=? WHERE id=?",params![src.to_string_lossy(),key])?;
    assert!(library::managed::release(&mut c,key).is_err());
    assert!(src.exists());
    Ok(())
}

#[test]
#[ignore = "Requires a read-only SQLite snapshot provided by the operator"]
fn v02_projection_rehearsal() -> Result<()> {
    let source=PathBuf::from(std::env::var("NAGI_REHEARSAL_SNAPSHOT")?);
    let dst=std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    std::fs::create_dir_all(&dst)?;
    let original=Connection::open_with_flags(&source,rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    original.backup(rusqlite::MAIN_DB,dst.join("study.sqlite"),None::<fn(rusqlite::backup::Progress)>)?;
    for _ in 0..2 {
        let copy=data::open(&dst)?;
        for table in ["works","cards","examples","reviews","sessions","tracking","files"]{
            let sql=format!("SELECT * FROM {table} ORDER BY rowid");
            let old=rows(&original,&sql,[])?;
            let new=rows(&copy,&sql,[])?;
            ensure!(old==new,"Alterações inesperadas em {table}");
            println!("{table}: {}",new.as_array().unwrap().len());
        }
        let _=data::home_summary(&copy)?;
    }
    assert_eq!(std::fs::read_dir(&dst)?.flatten().filter(|f|f.file_name().to_string_lossy().starts_with("study-antes-da-colecao-") && f.path().extension().is_some_and(|e|e=="sqlite")).count(),1);
    Ok(())
}
