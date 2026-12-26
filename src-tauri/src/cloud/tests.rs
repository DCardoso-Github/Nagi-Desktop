use super::*;
static GROUP: Mutex<()> = Mutex::new(());
fn setup() -> Result<(PathBuf, PathBuf, PathBuf)> {
    let base = std::env::temp_dir()
        .join("nagi-cloud-test")
        .join(Uuid::new_v4().to_string());
    let a = base.join("a");
    let b = base.join("b");
    let drive = base.join("drive");
    fs::create_dir_all(&drive)?;
    for path in [&a, &b] {
        data::open(path)?;
        run(
            path,
            &json!({"op":"save","folder":drive,"provider":"onedrive"}),
        )?;
    }
    let db = data::open(&a)?;
    db.execute_batch("INSERT INTO works(id,title,kind,path,changed) VALUES('w','海','Novel','D:/PRIVATE.epub',0);
    INSERT INTO cards(id,sense,term,reading,definition,source,created,word_audio,word_synth,deck,kind)
    VALUES('c','sense','海','うみ','mar','dic',0,'',0,'Nagi','term');
    INSERT INTO examples(id,card,work,sentence,target,offset16,pos,image,voice,synth,created) VALUES('e','c','w','海です','海',0,1,'','',0,0);
    INSERT INTO reviews VALUES('r','c',1000,3,1500,0,0,0,0,0);
    INSERT INTO review_examples VALUES('r','e');
    INSERT INTO card_format VALUES('c','<b>mar</b>','');")?;
    Ok((a, b, drive))
}
fn go(root: &Path) -> Result<Value> {
    Ok(run(root, &json!({"op":"sync"}))?["report"].take())
}
fn read(db: &Connection, sql: &str) -> Result<String> {
    Ok(db.query_row(sql, [], |r| r.get(0))?)
}
#[test]
fn android_and_windows_preserve_answer_time_and_policy() -> Result<()> {
    let _serial = GROUP.lock().unwrap_or_else(|e| e.into_inner());
    let (a,b,_)=setup()?;
    let mut db=data::open(&a)?;
    db.execute("INSERT INTO tags(card,labels) VALUES('c','idiomas')",[])?;
    db.execute("INSERT OR REPLACE INTO settings VALUES('review.schedule','{\"four\":true}')",[])?;
    let answer=review::grade(&mut db,&json!({"card":"c","id":"test-windows","grade":4,"reps":0,"example":"e"}))?;
    let cfg=config(&a)?;
    records::init(&db)?;
    let mut peer=records::snapshot(&mut db,&cfg)?;
    let at=answer["stamp"].as_i64().unwrap()+1;
    let due=at+900000;
    peer.reviews.push(json!({"card":"c","id":"test-phone","stamp":at,"grade":1,"skill":"listening",
        "duration":3000,"interval":0,"due":due,"difficulty":5.3,"stability":0.5,"fast":0,
        "policy":"android-fsrs6-v1","example":"e"}));
    peer.reviews.reverse();
    let mut other=data::open(&b)?;
    other.execute("INSERT OR REPLACE INTO settings VALUES('review.schedule','{\"four\":false,\"retry\":2}')",[])?;
    let second=config(&b)?;
    records::init(&other)?;
    let mut stats=Stats::default();
    for _ in 0..3 {
        records::merge(&mut other,&second,&peer,&mut stats,&Value::Null)?;
    }
    assert_eq!(stats.reviews,3);
    assert_eq!(read(&other,"SELECT skill FROM review_skills WHERE review='test-phone'")?,"listening");
    assert_eq!(read(&other,"SELECT labels FROM tags WHERE card='c'")?,"idiomas");
    assert_eq!(read(&other,"SELECT policy FROM review_policies WHERE review='test-phone'")?,"android-fsrs6-v1");
    assert_eq!(read(&other,"SELECT policy FROM review_policies WHERE review='test-windows'")?,"windows-fsrs7-v1");
    assert_eq!(read(&other,"SELECT json_array(reps,due,last_review) FROM cards WHERE id='c'")?,
               json!([3,due,at]).to_string());
    let opts=review::next(&other,"c",due)?;
    assert_eq!(opts.as_array().unwrap().len(),2);
    assert!(opts[1]["stability"].as_f64().is_some_and(|n| n>0.));
    let event=records::snapshot(&mut other,&second)?;
    assert!(event.reviews.iter().any(|r|r["id"]=="test-phone" && r["skill"]=="listening"));
    let original=event.reviews.iter().find(|r|r["id"]=="test-windows").unwrap();
    assert_eq!(original["due"],answer["due"]);
    assert_eq!(original["example"],"e");
    Ok(())
}

#[test]
fn principal_example_sync_does_not_change_reviews() -> Result<()> {
    let _serial = GROUP.lock().unwrap_or_else(|e| e.into_inner());
    let (a,b,_)=setup()?;
    let left=data::open(&a)?;
    let right=data::open(&b)?;
    left.execute_batch("INSERT INTO examples(id,card,work,sentence,target,offset16,pos,image,voice,synth,created)
        VALUES('x','c','w','海だ','海',0,2,'','',0,1);")?;
    crate::card_care::order(&left,"c",r#"["x","e"]"#,true)?;
    go(&a)?;
    go(&b)?;
    assert_eq!(read(&right,"SELECT active FROM example_sort")?,r#"["x","e"]"#);
    crate::card_care::order(&right,"c","",true)?;
    go(&b)?;
    go(&a)?;
    assert_eq!(read(&left,"SELECT active FROM example_sort")?,"");
    assert_eq!(read(&left,"SELECT previous FROM example_sort")?,r#"["x","e"]"#);
    assert_eq!(read(&left,"SELECT group_concat(id) FROM reviews")?,"r");
    Ok(())
}

#[test]
fn cloud_merge_review_and_conflict() -> Result<()> {
    let _serial = GROUP.lock().unwrap_or_else(|e| e.into_inner());
    let (a, b, drive) = setup()?;
    let left = data::open(&a)?;
    let right = data::open(&b)?;
    assert_eq!(go(&a)?["published"], 1);
    let dest = drive
        .join("Nagi-Sync/devices")
        .join(format!("{}.json", config(&a)?.device));
    assert!(!fs::read_to_string(&dest)?.contains("PRIVATE"));
    assert_eq!(go(&b)?["reviews"], 1);
    assert_eq!(
        read(&right, "SELECT definition FROM card_format")?,
        "<b>mar</b>"
    );
    assert_eq!(read(&right, "SELECT path FROM works")?, "");
    assert_eq!(go(&b)?["reviews"], 0);
    right.execute("UPDATE cards SET definition='oceano'", [])?;
    go(&b)?;
    assert_eq!(go(&a)?["updated"], 1);
    assert_eq!(read(&left, "SELECT definition FROM cards")?, "oceano");
    left.execute("UPDATE cards SET definition='esquerda'", [])?;
    right.execute("UPDATE cards SET definition='direita'", [])?;
    go(&a)?;
    let result = go(&b)?;
    assert!(text(&result["conflicts"][0], "local").contains("direita"));
    assert!(text(&result["conflicts"][0], "remote").contains("esquerda"));
    let key = required(&result["conflicts"][0], "key")?;
    assert_eq!(read(&right, "SELECT definition FROM cards")?, "direita");
    run(&b, &json!({"op":"sync","choice":{"key":key,"use":"local"}}))?;
    go(&a)?;
    assert_eq!(read(&left, "SELECT definition FROM cards")?, "direita");
    assert_eq!(
        read(&left, "SELECT CAST(count(*) AS TEXT) FROM reviews")?,
        "1"
    );
    assert_eq!(go(&b)?["conflicts"], json!([]));
    assert_eq!(read(&left, "SELECT path FROM works")?, "D:/PRIVATE.epub");
    fs::write(&dest, b"{bad")?;
    assert!(go(&b).is_err());
    assert_eq!(read(&right, "SELECT definition FROM cards")?, "direita");
    Ok(())
}
#[test]
fn cloud_has_independent_content_choices() -> Result<()> {
    let _serial = GROUP.lock().unwrap_or_else(|e| e.into_inner());
    let (a, b, drive) = setup()?;
    let left = data::open(&a)?;
    let right = data::open(&b)?;
    let image = a.join("media/art.jpg");
    let word = a.join("media/word.wav");
    fs::write(&word, b"sample voice")?;
    fs::write(&image, b"sample picture")?;
    left.execute("UPDATE cards SET word_audio=?", [word.to_string_lossy()])?;
    left.execute("UPDATE examples SET image=?", [image.to_string_lossy()])?;
    dict::db(&a)?.execute_batch("INSERT INTO packages VALUES('Teste','1',1,1);INSERT INTO terms VALUES('海','うみ','mar','Teste','t1',1,'term');")?;
    go(&a)?;
    go(&b)?;
    assert!(!drive.join("Nagi-Sync/assets").exists());
    assert!(!drive.join("Nagi-Sync/dictionaries").exists());
    let opts = json!({"op":"save","folder":drive,"provider":"google","pronunciation":true,"media":true,"dictionaries":true});
    run(&a, &opts)?;
    assert_eq!(go(&a)?["uploaded"], 2);
    assert_eq!(go(&a)?["uploaded"], 0);
    assert_eq!(go(&b)?["downloaded"], 0);
    run(
        &b,
        &json!({"op":"save","folder":drive,"provider":"google","pronunciation":true}),
    )?;
    assert_eq!(go(&b)?["downloaded"], 1);
    assert_eq!(read(&right, "SELECT image FROM examples")?, "");
    assert_eq!(
        fs::read(read(&right, "SELECT word_audio FROM cards")?)?,
        b"sample voice"
    );
    run(&b, &opts)?;
    let result = go(&b)?;
    assert_eq!(result["dictionaries"], 1);
    assert_eq!(result["downloaded"], 1);
    assert_eq!(
        fs::read(read(&right, "SELECT image FROM examples")?)?,
        b"sample picture"
    );
    assert_eq!(read(&dict::db(&b)?, "SELECT definition FROM terms")?, "mar");
    assert_eq!(go(&b)?["dictionaries"], 0);
    run(&b, &json!({"op":"disconnect"}))?;
    assert!(go(&b).is_err());
    assert!(drive.join("Nagi-Sync/vault.id").exists());
    Ok(())
}

#[test]
fn partial_media_does_not_block_cards_or_reviews() -> Result<()> {
    let _serial = GROUP.lock().unwrap_or_else(|e| e.into_inner());
    let (a, b, drive) = setup()?;
    let word = a.join("media/word.wav");
    fs::write(&word, b"recording")?;
    data::open(&a)?.execute("UPDATE cards SET word_audio=?", [word.to_string_lossy()])?;
    let opts = json!({"op":"save","folder":drive,"provider":"google","pronunciation":true});
    run(&a, &opts)?;
    run(&b, &opts)?;
    go(&a)?;
    let file = drive
        .join("Nagi-Sync/assets")
        .join(format!("{}.wav", hash(b"recording")));
    fs::write(&file, b"incomplete")?;
    let result = go(&b)?;
    assert_eq!(result["reviews"], 1);
    assert_eq!(result["published"], 1);
    assert_eq!(result["warnings"].as_array().unwrap().len(), 1);
    assert_eq!(read(&data::open(&b)?, "SELECT word_audio FROM cards")?, "");
    fs::write(&file, b"recording")?;
    assert_eq!(go(&b)?["downloaded"], 1);
    run(&b, &json!({"op":"disconnect"}))?;
    assert!(!config(&b)?.pronunciation);
    Ok(())
}

#[test]
fn concurrent_reviews_converge_without_losing_history() -> Result<()> {
    let _serial = GROUP.lock().unwrap_or_else(|e| e.into_inner());
    let (a, b, drive) = setup()?;
    go(&a)?;
    go(&b)?;
    let left = data::open(&a)?;
    let right = data::open(&b)?;
    for (db, id, t, grade) in [(&left, "desktop", 120000, 2), (&right, "laptop", 100000, 4)] {
        db.execute(
            "INSERT INTO reviews VALUES(?,'c',?,?,500,0,0,0,0,0)",
            params![id, t, grade],
        )?;
        review::replay(db, "c")?;
    }
    go(&a)?;
    assert_eq!(go(&b)?["reviews"], 1);
    assert_eq!(go(&a)?["reviews"], 1);
    assert_eq!(go(&b)?["reviews"], 0);
    let state =
        "SELECT json_array(reps,due,last_review,stability,difficulty) FROM cards WHERE id='c'";
    assert_eq!(read(&left, state)?, read(&right, state)?);
    assert_eq!(
        read(&left, "SELECT cast(count(*) as text) FROM reviews")?,
        "3"
    );
    left.execute("INSERT INTO card_trash VALUES('c',?, '')", [stamp()])?;
    assert_eq!(go(&a)?["published"], 0);
    assert_eq!(go(&b)?["published"], 1);
    fs::write(drive.join("Nagi-Sync/vault.id"), Uuid::new_v4().to_string())?;
    assert!(go(&a).is_err());
    Ok(())
}

#[test]
fn bank_needs_opt_in_and_is_verified() -> Result<()> {
    let _serial = GROUP.lock().unwrap_or_else(|e| e.into_inner());
    let (a, b, drive) = setup()?;
    let bank = a.join("android.db");
    Connection::open(&bank)?.execute_batch("CREATE TABLE entries(expression,reading,source,file);CREATE TABLE android(source,file,data);")?;
    pronunciation::setup(&data::open(&a)?, &bank.to_string_lossy())?;
    let options = json!({"op":"save","folder":drive,"provider":"google","voiceBank":true});
    run(&a, &options)?;
    assert_eq!(go(&a)?["warnings"], json!([]));
    go(&b)?;
    assert!(pronunciation::mobile_bank(&data::open(&b)?)?.is_none());
    run(&b, &options)?;
    assert_eq!(go(&b)?["warnings"], json!([]));
    assert_eq!(
        fs::read(bank)?,
        fs::read(pronunciation::mobile_bank(&data::open(&b)?)?.unwrap())?
    );
    Ok(())
}

#[test]
fn metadata_and_history_without_files()->Result<()> {
    let dir=std::env::temp_dir().join(Uuid::new_v4().to_string());
    let mut c=data::open(&dir)?;
    c.execute_batch("INSERT INTO works(id,title,kind,changed,path) VALUES('local','Obra','Vídeo',5,'C:/private/movie.mp4');
        INSERT INTO tracking VALUES('local',3,12,'episódio',9,'continuar');
        INSERT INTO annotations VALUES('local','marks','[]');")?;
    let mut first=json!({});
    activity::publish(&c,&mut first)?;
    assert_eq!(first["works"][0]["details"]["tracking"]["rating"],9);
    assert!(!first.to_string().contains("private"));
    let doc=json!({"works":[{"id":"local","title":"作品 第1話","changed":16,"kind":"Vídeo","position":45.5,"progress":"00:45","marksAt":13,"marks":[{"pos":13.0,"label":"ここ"}]}],
        "sessions":[{"id":"s","work":"local","stamp":13,"seconds":45,"listening":39,"chars":12,"pages":2,"note":"Android"}]});
    activity::receive(&mut c,&doc)?;
    activity::receive(&mut c,&doc)?;
    activity::receive(&mut c,&first)?;
    let mut next=json!({});
    activity::publish(&c,&mut next)?;
    assert_eq!(next["sessions"].as_array().unwrap().len(),1);
    assert_eq!(next["sessions"][0]["listening"],39);
    assert_eq!(next["works"][0]["marks"][0]["label"],"ここ");
    assert_eq!(next["works"][0]["position"],45.5);
    assert_eq!(data::work(&c,"local")?.0,"C:/private/movie.mp4");
    Ok(())
}

#[test]
fn lan_works_only_preserves_mobile_collection() -> Result<()> {
    let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
    let c = data::open(&dir)?;
    let src = dir.join("a.txt");
    fs::write(&src, "朝")?;
    c.execute("INSERT INTO works(id,title,kind,path,changed) VALUES('local','作品','Novel',?,100)", params![src.to_string_lossy()])?;
    c.execute_batch("INSERT INTO cards(id,sense,term,reading,definition,source,created,word_audio,word_synth,deck,kind)
    VALUES('c','sense','海','うみ','mar','dic',0,'',0,'Nagi','term');")?;
    let file = dir.join("work.nagi");
    bundle::write(&dir, &c, &json!({"deck":"","works":["local"],"media":true}), &file)?;
    let mut archive = zip::ZipArchive::new(fs::File::open(&file)?)?;
    let meta: Value = serde_json::from_reader(archive.by_name("nagi.json")?)?;
    assert_eq!(meta["worksOnly"], true);
    assert_eq!(meta["settings"],json!([]));
    assert_eq!(meta["options"],json!({}));
    assert_eq!(meta["cards"].as_array().unwrap().len(), 0);
    assert_eq!(meta["works"][0]["id"], "local");
    let path = meta["works"][0]["path"].as_str().unwrap();
    assert!(path.starts_with("media/"));
    assert_eq!(archive.by_name(path)?.size(), 3);
    drop(archive);
    drop(c);
    fs::remove_dir_all(dir)?;
    Ok(())
}

#[test]
fn lan_android_links_files_to_cloud_records_without_rewinding() -> Result<()> {
    let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
    let mut c = data::open(&dir)?;
    c.execute_batch("INSERT INTO works(id,title,kind,position,changed) VALUES('w','朝 第1巻','Novel',80,200);")?;
    let file = dir.join("delta.nagi");
    let manifest = json!({
        "format":"nagi/1","delta":true, "lanWorks":["w"],
        "works":[{"id":"w","kind":"Novel","title":"朝 第1巻","position":0,"changed":50,"status":"Em andamento",
            "progress":"","cover":"","subtitle":"","path":"media/朝_第1巻.txt"}],
        "narration":[{"work":"w","path":"media/朝.m4a"}]
    });
    let mut zip = zip::ZipWriter::new(fs::File::create_new(&file)?);
    let options = zip::write::SimpleFileOptions::default();
    zip.start_file("nagi.json", options)?;
    serde_json::to_writer(&mut zip, &manifest)?;
    for path in ["media/朝_第1巻.txt","media/朝.m4a"] {
        zip.start_file(path, options)?;
        zip.write_all(b"test")?;
    }
    zip.finish()?;
    for _ in 0..2 {
        bundle::read(&dir, &mut c, &file, true)?;
        let result = rows(&c,"SELECT w.position,w.path,n.path AS audio FROM works w JOIN narration n ON n.work=w.id",[])?;
        assert_eq!(result.as_array().unwrap().len(), 1);
        assert_eq!(result[0]["position"].as_f64(), Some(80.));
        for field in ["path", "audio"] {
            assert_eq!(fs::read(text(&result[0],field))?, b"test");
        }
    }
    drop(c);
    fs::remove_dir_all(dir)?;
    Ok(())
}

#[test]
fn drive_package_preserves_disabled_metadata_and_local_choices() -> Result<()> {
    let _serial = GROUP.lock().unwrap_or_else(|e| e.into_inner());
    let (a,b,_) = setup()?;
    let db=dict::db(&a)?;
    db.execute_batch("INSERT INTO packages VALUES('Frequency','r1',1,5);
        INSERT INTO preferences VALUES('Frequency',0,0);
        INSERT INTO meta VALUES('音','おと','freq','Frequency','23');")?;
    let sources=online::run(&a,&json!({"cmd":"sources"}))?;
    let item=sources.as_array().unwrap().iter().find(|v|v["id"]=="Frequency").unwrap();
    assert_eq!(item["enabled"],0);
    assert!(!sources.to_string().contains("PRIVATE"));
    let args=json!({"cmd":"prepare","key":"dictionary:Frequency","index":0});
    let package=online::run(&a,&args)?;
    let bytes=online::source(&a,&args)?;
    online::write(&b,&json!({"key":"dictionary:Frequency","index":0,"sha":hash(&bytes)}),&bytes)?;
    let target=dict::db(&b)?;
    target.execute_batch("INSERT INTO packages VALUES('Words','r1',1,1);
        INSERT INTO preferences VALUES('Words',0,1);")?;
    online::run(&b,&json!({"cmd":"finish","item":{"id":"Frequency","slot":"dictionary","ext":"gz","size":package["size"]},
        "order":["Frequency","Words"],"baseline":[{"title":"Words","enabled":true}],
        "states":[{"title":"Frequency","enabled":false},{"title":"Words","enabled":true}]}))?;
    let applied=dict::list(&target)?;
    assert_eq!(applied[0]["title"],"Frequency");
    assert_eq!(applied[0]["enabled"],0);
    assert_eq!(applied[1]["enabled"],1);
    assert_eq!(target.query_row("SELECT info FROM meta WHERE dict='Frequency'",[],|r|r.get::<_,String>(0))?,"23");
    Ok(())
}

#[test]
fn drive_packs_recordings_from_local_audio_for_a_clean_install() -> Result<()> {
    let _serial = GROUP.lock().unwrap_or_else(|e| e.into_inner());
    let (a,b,_) = setup()?;
    let source=a.join("entries.db");
    Connection::open(&source)?.execute_batch("CREATE TABLE entries(expression,reading,source,file,display);
        INSERT INTO entries VALUES('海','うみ','NHK','a.ogg','N');")?;
    fs::create_dir_all(a.join("NHK_files"))?;
    fs::write(a.join("NHK_files/a.ogg"),[42;120])?;
    pronunciation::setup(&data::open(&a)?, &source.to_string_lossy())?;
    let key="bank:pronunciation";
    let args=json!({"cmd":"prepare","key":key,"index":0});
    let packed=online::run(&a,&args)?;
    let bytes=online::source(&a,&args)?;
    online::write(&b,&json!({"key":key,"index":0,"sha":hash(&bytes)}),&bytes)?;
    online::run(&b,&json!({"cmd":"finish","item":{"id":"pronunciation","slot":"bank","ext":"db","size":packed["size"]}}))?;
    let received=pronunciation::mobile_bank(&data::open(&b)?)?.unwrap();
    let db=Connection::open(received)?;
    let restored:Vec<u8>=db.query_row("SELECT data FROM android JOIN entries USING(source,file) WHERE expression='海'",[],|r|r.get(0))?;
    assert_eq!(restored,vec![42;120]);
    Ok(())
}

#[test]
fn v02_transfer_reset_and_replay() -> Result<()> {
    let open=||data::open(&std::env::temp_dir().join(Uuid::new_v4().to_string()));
    let mut a=open()?;
    let mut b=open()?;
    let request=json!({"create":[{"id":"book","title":"空","kind":"Novel"}],
        "ops":[{"v":2,"kind":"entry","at":10,"id":"m","work":"book","stamp":1},
            {"v":2,"kind":"personal","at":11,"id":"p","work":"book","data":{"effort":"Adequado","score":"9"}}]});
    crate::collection_v2::save(&mut a,&request)?;
    let mut first=json!({});
    activity::publish(&a,&mut first)?;
    b.execute("INSERT INTO works(id,title,kind,changed) VALUES ('book','空','Novel',0)",[])?;
    activity::receive(&mut b,&first)?;
    crate::collection_v2::save(&mut b,&json!({"ops":[{"v":2,"kind":"reset","id":"again","work":"book","ids":["book"],"at":80}]}))?;
    let mut next=json!({});
    activity::publish(&b,&mut next)?;
    for doc in [&next,&first,&next]{ activity::receive(&mut a,doc)?; }
    assert_eq!(crate::collection_v2::publish(&a)?,next["collectionV2"]);
    assert_eq!(crate::collection_v2::generation(&a,"book")?,"again");
    let event=json!({"id":"late","work":"book","seconds":44,"position":44,"evidence":{"gen":""}});
    assert_eq!(data::session(&mut a,&event)?["ignored"],true);
    Ok(())
}

#[test]
fn v02_reinstall_matches_only_verified_bytes_without_sharing_paths() -> Result<()> {
    let source=std::env::temp_dir().join(Uuid::new_v4().to_string());
    let replica=std::env::temp_dir().join(Uuid::new_v4().to_string());
    let mut original=data::open(&source)?;
    let mut restored=data::open(&replica)?;
    let file=source.join("episode.mkv");
    std::fs::write(&file,"test clip")?;
    let key=data::add_work(&mut original,&json!({"kind":"Vídeo","title":"空","path":file}))?;
    let id=key.as_str().unwrap();
    let mut doc=json!({});
    activity::publish(&original,&mut doc)?;
    assert!(!doc.to_string().contains("episode.mkv"));
    restored.execute("INSERT INTO works(id,title,kind,changed) VALUES (?,'空','Vídeo',0)",[id])?;
    activity::receive(&mut restored,&doc)?;
    assert!(data::work(&restored,id)?.0.is_empty());
    let different=replica.join("other.mkv");
    std::fs::write(&different,"different clip")?;
    let other=data::add_work(&mut restored,&json!({"kind":"Vídeo","title":"空","path":different}))?;
    assert_ne!(key,other);
    let moved=replica.join("new-name.mkv");
    std::fs::copy(&file,&moved)?;
    let same=data::add_work(&mut restored,&json!({"kind":"Vídeo","title":"別名","path":moved,"skipExisting":true}))?;
    assert_eq!(key,same);
    assert!(std::path::Path::new(&data::work(&restored,id)?.0).exists());
    Ok(())
}
