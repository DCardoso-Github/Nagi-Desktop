//! E2 rehearsal. Never load this migration in data::open until legacy writers
//! and existing profile backups can be reconciled with the new identifiers.
use super::*;
use rusqlite::{TransactionBehavior, MAIN_DB};

const NEXT: &str = include_str!("migrations/009_library_identity.sql");

fn version(c: &Connection) -> Result<i64> {
    Ok(c.query_row("PRAGMA user_version", [], |r| r.get(0))?)
}

fn verify(c: &Connection) -> Result<()> {
    ensure!(c.query_row("PRAGMA integrity_check", [], |r| r.get::<_,String>(0))? == "ok");
    ensure!(!c.prepare("PRAGMA foreign_key_check")?.exists([])?);
    Ok(())
}

fn upgrade(c: &mut Connection, stop_before_commit: bool) -> Result<()> {
    c.pragma_update(None, "foreign_keys", true)?;
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    match version(&tx)? {
        8 => tx.execute_batch(NEXT)?,
        9 => (),
        other => bail!("Esquema incompatível: {other}"),
    }
    verify(&tx)?;
    ensure!(!tx.prepare(
        "SELECT 1 FROM editions e LEFT JOIN library_edition_links l ON e.id=l.edition
        LEFT JOIN library_adaptations a ON l.adaptation=a.id
        WHERE a.id IS NULL OR a.kind<>e.kind"
    )?.exists([])?);
    ensure!(!stop_before_commit, "interrompido antes de confirmar");
    tx.commit()?;
    Ok(())
}

fn original() -> Result<PathBuf> {
    let root = home_tests::fixture(6, 10, 20)?;
    let c = data::open(&root)?;
    c.execute_batch(r#"
        BEGIN;
        UPDATE works SET title='同じ名前',kind='Anime',position=736 WHERE id IN ('w3','w4');
        UPDATE works SET title='同じ名前' WHERE id IN ('w1','w2','w5','w6');
        INSERT INTO series VALUES('s1','同じ名前'),('s2','同じ名前');
        INSERT INTO editions VALUES
          ('e1','s1','A','A','Mangá'),('e2','s1','B','B','Anime'),('e3','s2','C','C','Mangá');
        INSERT INTO parts VALUES
          ('w1','e1',1),('w2','e1',1),('w3','e2',1),('w4','e2',1),('w5','e3',1),('w6','e3',NULL);
        INSERT INTO library_decisions(work,plan) VALUES
          ('w3','{"axis":"episode","season":1}'),('w4','{"axis":"episode","season":2}');
        INSERT INTO files(id,work,digest,signature) SELECT 'file:'||id,id,'digest:'||id,'original' FROM works;
        INSERT INTO settings VALUES('trash:w5','1'),('series:w1','選択');
        INSERT INTO examples VALUES('ex','c1','w1','練習する','練習',0,42,'panel.png','',0,1);
        COMMIT;
    "#)?;
    Ok(root)
}

fn identical(old: &Connection, new: &Connection) -> Result<()> {
    verify(new)?;
    for name in ["works","editions","series","parts","files","settings","sessions",
                 "library_decisions","examples","cards","reviews"] {
        let sql = format!("SELECT * FROM {name} ORDER BY rowid");
        assert_eq!(rows(old,&sql,[])?,rows(new,&sql,[])?,"{name}");
    }
    Ok(())
}

#[test]
fn rehearsal_is_recoverable_and_preserves_references() -> Result<()> {
    let root = original()?;
    let target = root.join("trial.sqlite");
    let backup = root.join("recovery.sqlite");
    let source = data::open(&root)?;
    source.backup(MAIN_DB,&backup,None::<fn(rusqlite::backup::Progress)>)?;
    let mut db = Connection::open(&target)?;
    db.restore(MAIN_DB,&backup,None::<fn(rusqlite::backup::Progress)>)?;
    identical(&source,&db)?;
    let failure = upgrade(&mut db,true).unwrap_err();
    assert_eq!(failure.to_string(),"interrompido antes de confirmar");
    drop(db);
    let mut db = Connection::open(&target)?;
    assert_eq!(version(&db)?,8);
    assert!(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='library_adaptations'")?.exists([])?);
    identical(&source,&db)?;
    upgrade(&mut db,false)?;
    drop(db); // lost acknowledgement after commit
    for _ in 0..2 {
        let mut reopened = Connection::open(&target)?;
        upgrade(&mut reopened,false)?;
        assert_eq!(version(&reopened)?,9);
        identical(&source,&reopened)?;
        assert_eq!(rows(&reopened,"SELECT count(*) total, count(DISTINCT adaptation) groups_seen FROM library_edition_links",[])?,
            json!([{"total":3,"groups_seen":3}]));
        assert_eq!(rows(&reopened,"SELECT edition,number,affected FROM library_number_conflicts",[])?,
            json!([{"edition":"e1","number":1,"affected":2}]));
        assert!(!reopened.prepare("SELECT 1 FROM library_adaptations WHERE franchise IS NOT NULL")?.exists([])?);
    }
    let mut recovered = Connection::open(root.join("restored.sqlite"))?;
    recovered.restore(MAIN_DB,&backup,None::<fn(rusqlite::backup::Progress)>)?;
    assert_eq!(version(&recovered)?,8);
    identical(&source,&recovered)?;
    drop(recovered);
    drop(source);
    std::fs::remove_dir_all(root)?;
    Ok(())
}

#[test]
fn conflicting_editor_keeps_first_result_and_rejects_entire_second_batch() -> Result<()> {
    let root = original()?;
    let path = root.join("trial.sqlite");
    data::open(&root)?.backup(MAIN_DB,&path,None::<fn(rusqlite::backup::Progress)>)?;
    let mut a = Connection::open(&path)?;
    upgrade(&mut a,false)?;
    let mut b = Connection::open(&path)?;
    upgrade(&mut b,false)?;
    let clock = |db:&Connection| db.query_row("SELECT revision FROM library_clock WHERE domain='identity'",[],|r|r.get::<_,i64>(0));
    let before = clock(&b)?;
    let change = |db:&mut Connection, ids:&[&str], title:&str| -> Result<()> {
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        for id in ids {
            ensure!(tx.execute("UPDATE library_adaptations SET title=?,revision=revision+1 WHERE id=? AND revision=1",params![title,id])? == 1,"versão divergente");
        }
        tx.commit()?;
        Ok(())
    };
    change(&mut a,&["edition:e1"],"Edição A")?;
    let draft = ["edition:e3","edition:e1"];
    assert_eq!(change(&mut b,&draft,"Edição B").unwrap_err().to_string(),"versão divergente");
    assert_eq!(clock(&b)?,before+1);
    assert_eq!(rows(&b,"SELECT title,revision FROM library_adaptations WHERE kind='Mangá' ORDER BY id",[])?,
        json!([{"title":"Edição A","revision":2},{"title":"同じ名前","revision":1}]));
    a.pragma_update(None,"user_version",10)?;
    assert!(upgrade(&mut b,false).is_err());
    assert_eq!(version(&a)?,10);
    drop(a);
    drop(b);
    std::fs::remove_dir_all(root)?;
    Ok(())
}
