use super::*;

fn command(scope:&str, revision:i64, previous:&[&str], selected:&[&str]) -> Value {
    json!({
        "op":"linkTitles","scope":scope,"revision":revision,
        "request":uuid::Uuid::new_v4().to_string(),"previous":previous,"selected":selected,
        "title":"メダリスト"
    })
}

#[test]
fn manual_franchise_survives_reopen_replay_and_unlink() -> Result<()> {
    let root = home_tests::fixture(4,5,10)?;
    let request = command("franchise",0,&["w1"],&["w1","w2","w3"]);
    {
        let mut db = data::open(&root)?;
        db.execute_batch("
          UPDATE works SET position=736,kind='Anime' WHERE id='w2';
          UPDATE works SET kind='Novel' WHERE id='w3';
          INSERT INTO settings(key,value) VALUES('series:w1','Original');")?;
        let before = data::home_summary(&db)?;
        assert_eq!(before["libraryRevision"],0);
        assert_eq!(library::action(&root,&mut db,&request,None)?["revision"],1);
    }
    {
        let mut db = data::open(&root)?;
        let full=data::snapshot(&db,&dict::db(&root)?)?;
        let slim=data::home_summary(&db)?;
        assert_eq!(full["works"],slim["works"]);
        assert_eq!(full["libraryRevision"],1);
        let items=full["works"].as_array().unwrap();
        let item=|key:&str|items.iter().find(|w|w["id"]==key).unwrap();
        assert_eq!(item("w1")["franchiseId"],item("w3")["franchiseId"]);
        assert_eq!(item("w2")["franchiseTitle"],"メダリスト");
        assert!(item("w4")["franchiseId"].is_null());
        assert_eq!(item("w1")["position"].as_f64(),Some(42.0));
        assert_eq!(item("w2")["position"].as_f64(),Some(736.0));
        assert_eq!(editorial::save(&mut db,&request)?["revision"],1);
        let mut replay=request.clone();
        replay["title"]=json!("Alterado");
        assert!(editorial::save(&mut db,&replay).is_err());
        let mut detach=command("franchise",1,&["w1","w2","w3"],&[]);
        detach["automatic"]=json!(true);
        detach["id"]=item("w1")["franchiseId"].clone();
        assert_eq!(editorial::save(&mut db,&detach)?["revision"],2);
        assert!(!db.prepare("SELECT 1 FROM editorial_members")?.exists([])?);
        assert!(!db.prepare("PRAGMA foreign_key_check")?.exists([])?);
        assert!(db.prepare("SELECT 1 FROM settings WHERE key='series:w1' AND value='Original'")?.exists([])?);
    }
    std::fs::remove_dir_all(root)?;
    Ok(())
}

#[test]
fn stale_edit_mixed_formats_trash_and_mid_batch_failure_never_partially_write() -> Result<()> {
    let root = home_tests::fixture(5,5,10)?;
    {
        let mut a=data::open(&root)?;
        let mut b=data::open(&root)?;
        a.execute_batch("UPDATE works SET kind='Novel' WHERE id='w4';
            INSERT INTO settings VALUES('trash:w5','1');")?;
        let draft=command("adaptation",0,&["w2"],&["w2","w3"]);
        let first=command("adaptation",0,&["w1"],&["w1","w2"]);
        editorial::save(&mut a,&first)?;
        assert_eq!(editorial::save(&mut b,&draft)?["conflict"],true);
        for rejected in ["w4","w5","missing"] {
            let attempt=command("adaptation",1,&["w1"],&["w1",rejected]);
            assert!(editorial::save(&mut b,&attempt).is_err());
        }
        a.execute_batch("CREATE TEMP TRIGGER simulate_disk_error BEFORE INSERT ON editorial_members
           WHEN new.work='w3' BEGIN SELECT RAISE(ABORT,'test'); END;")?;
        assert!(editorial::save(&mut a,&command("adaptation",1,&["w1"],&["w1","w3"])).is_err());
        assert_eq!(editorial::revision(&b)?,1);
        assert_eq!(rows(&b,"SELECT work FROM editorial_members ORDER BY work",[])?,
            json!([{"work":"w1"},{"work":"w2"}]));
        assert_eq!(b.query_row("SELECT count(*) FROM editorial_groups",[],|r|r.get::<_,i64>(0))?,1);
    }
    std::fs::remove_dir_all(root)?;
    Ok(())
}

#[test]
fn adaptation_cannot_silently_combine_two_franchises_with_the_same_name() -> Result<()> {
    let root = home_tests::fixture(4,5,10)?;
    {
        let mut db = data::open(&root)?;
        editorial::save(&mut db, &command("franchise",0,&["w1"],&["w1","w2"]))?;
        editorial::save(&mut db, &command("franchise",1,&["w3"],&["w3","w4"]))?;
        let error = editorial::save(&mut db, &command("adaptation",2,&["w1"],&["w1","w3"])).unwrap_err();
        assert!(error.to_string().contains("franquia"));
        assert_eq!(editorial::revision(&db)?, 2);
        assert_eq!(db.query_row("SELECT count(DISTINCT group_id) FROM editorial_members",[],|r|r.get::<_,i64>(0))?,2);
        assert_eq!(db.query_row("SELECT count(*) FROM editorial_members",[],|r|r.get::<_,i64>(0))?,4);
    }
    std::fs::remove_dir_all(root)?;
    Ok(())
}
