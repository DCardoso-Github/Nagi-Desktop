//! Synthetic data only. Keep timing probes out of normal CI runs.
use super::*;

pub(super) fn fixture(works: i64, cards: i64, reviews: i64) -> Result<PathBuf> {
    let root = std::env::temp_dir().join("nagi-home").join(uuid::Uuid::new_v4().to_string());
    let c = data::open(&root)?;
    c.execute_batch(&format!("
        BEGIN;
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<{works})
        INSERT INTO works(id,title,kind,path,position,progress,changed)
        SELECT 'w'||i,'春の空 '||i,'Mangá','sample/'||i||'.cbz',42,'Página 42',i FROM n;
        INSERT INTO sessions SELECT 's'||id,id,1700000000000+changed*600000,300,'',0 FROM works;
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<{cards})
        INSERT INTO cards(id,sense,term,reading,definition,source,created,word_audio,word_synth,deck,kind,reps,due)
        SELECT 'c'||i,'sense'||i,'練習','れんしゅう','繰り返して習うこと。','例',i,'',0,'学習','term',i%5,0 FROM n;
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<{reviews})
        INSERT INTO reviews SELECT 'r'||i,'c'||(1+(i-1)%{cards}),1700000000000+i*60000,3,1400,1,0,1,1,1 FROM n;
        COMMIT;"))?;
    Ok(root)
}

#[test]
fn restore_home_fixture() -> Result<()> {
    let root = fixture(3, 50, 250)?;
    {
        let original = data::open(&root)?;
        let copy = root.join("backup.sqlite");
        original.backup(rusqlite::MAIN_DB, &copy, None::<fn(rusqlite::backup::Progress)>)?;
        let mut restored = Connection::open_in_memory()?;
        restored.restore(rusqlite::MAIN_DB, &copy, None::<fn(rusqlite::backup::Progress)>)?;
        assert_eq!(restored.query_row("PRAGMA integrity_check", [], |r| r.get::<_,String>(0))?,"ok");
        assert!(!restored.prepare("PRAGMA foreign_key_check")?.exists([])?);
        for table in ["works","sessions","cards","reviews","settings"] {
            let sql = format!("SELECT * FROM {table} ORDER BY rowid");
            assert_eq!(rows(&original,&sql,[])?,rows(&restored,&sql,[])?);
        }
    }
    std::fs::remove_dir_all(root)?;
    Ok(())
}

#[test]
fn home_consistent_with_collection_and_queue() -> Result<()> {
    let root = fixture(3, 5, 10)?;
    {
        let c = data::open(&root)?;
        c.execute_batch("
            INSERT INTO settings VALUES('suspended:c1','1'),('minutes','40'),('trash:w2','1');
            INSERT INTO card_trash VALUES('c2',1,'test');
            UPDATE cards SET due=9999999999999 WHERE id='c3';
        ")?;
        let full = data::snapshot(&c, &dict::db(&root)?)?;
        let summary = data::home_summary(&c)?;
        for key in ["works","settings","drafts"] {
            assert_eq!(summary[key],full[key]);
        }
        for key in ["examples","cards","reviews","instant","imports"] {
            assert!(summary.get(key).is_none());
        }
        assert_eq!(summary["works"].as_array().unwrap().len(),2);
        let total: i64 = summary["answers"].as_array().unwrap().iter()
            .map(|v| v["total"].as_i64().unwrap()).sum();
        assert_eq!(total, full["reviews"].as_array().unwrap().len() as i64);
        assert_eq!(total,8);
        for (actual, expected) in summary["sessions"].as_array().unwrap().iter()
            .zip(full["sessions"].as_array().unwrap()) {
            for key in ["stamp","seconds","work","id","manual"] {
                assert_eq!(actual[key],expected[key]);
            }
        }
        assert_eq!(data::home_counts(&c,&Value::Null,3_000_000)?,(1,1));
        let instant = json!({"scores":{"c3":0.8,"c4":0.91},"retention":0.9,"cooldown":30});
        assert_eq!(data::home_counts(&c,&instant,1_799_999)?,(0,1));
        assert_eq!(data::home_counts(&c,&instant,1_800_000)?,(1,1));
        c.execute("UPDATE cards SET deck='日本語::動画' WHERE id='c4'",[])?;
        let mut overridden = instant;
        overridden["targets"] = json!({"日本語":95});
        assert_eq!(data::home_counts(&c,&overridden,1_800_000)?,(2,1));
    }
    std::fs::remove_dir_all(root)?;
    Ok(())
}

#[test]
#[ignore = "Manual IPC payload benchmark, 30 samples per dataset"]
fn measure_home() -> Result<()> {
    let action = std::env::var("NAGI_BENCH_ACTION").unwrap_or_else(|_|"snapshot".to_string());
    ensure!(matches!(action.as_str(), "snapshot" | "homeSummary" | "browserSnapshot"));
    let clients = std::env::var("NAGI_BENCH_CLIENTS").unwrap_or_else(|_| "1".into()).parse::<usize>()?;
    ensure!(clients == 1 || clients == 3);
    for (works,cards,reviews) in [(5,50,250),(200,8000,40000),(1000,20000,100000)] {
        let root = fixture(works,cards,reviews)?;
        let mut samples = Vec::new();
        let mut bytes = 0;
        execute(&root,&action,&json!({}),None)?;
        for _ in 0..30 {
            let t = std::time::Instant::now();
            let read = || -> Result<usize> {
                let payload = execute(&root,&action,&json!({}),None)?;
                assert_eq!(payload["works"].as_array().unwrap().len(),works as usize);
                Ok(serde_json::to_vec(&payload)?.len())
            };
            bytes = if clients == 1 {
                read()?
            } else {
                // Time a group of independent requests until the slowest completes.
                std::thread::scope(|scope| -> Result<usize> {
                    let pending: Vec<_> = (0..clients).map(|_| scope.spawn(read)).collect();
                    let mut total = 0;
                    for job in pending {
                        total += job.join().expect("reader thread panicked")?;
                    }
                    Ok(total)
                })?
            };
            samples.push(t.elapsed().as_micros());
        }
        println!("{}",json!({"action":action,"works":works,"cards":cards,"reviews":reviews,"clients":clients,"bytes":bytes,"us":samples}));
        std::fs::remove_dir_all(root)?;
    }
    Ok(())
}

#[test]
fn progressive_views_preserve_totals_and_history() -> Result<()> {
    let root = fixture(2, 8, 32)?;
    {
        let c = data::open(&root)?;
        let dictionary = dict::db(&root)?;
        c.execute_batch(
            "INSERT INTO card_trash VALUES('c2',1,'test');
            INSERT INTO settings VALUES('suspended:c1','1');
            INSERT INTO card_study(card,deferred) VALUES ('c4',9999999999999);
            INSERT INTO review_context(review,payload) VALUES('r3','{\"deck\":\"空\"}');",
        )?;
        c.execute(
            "UPDATE reviews SET stamp=?,grade=1 WHERE id='r3'",
            [stamp() - 3_600_000],
        )?;
        dictionary.execute("INSERT INTO levels VALUES('練習','れんしゅう','N2')", [])?;
        let full = data::snapshot(&c, &dictionary)?;
        let home = data::dashboard(&c, &Value::Null, true)?;
        assert_eq!(home["pending"], true);
        assert_eq!(home["fresh"], 1);
        assert_eq!(home["answers"], data::home_summary(&c)?["answers"]);
        let targets = json!({"学習":85});
        let ready = data::home_with_targets(&c, &targets)?;
        let counts = data::dashboard_counts(&c, &targets)?;
        for key in ["due", "fresh"] {
            assert_eq!(counts[key], ready[key]);
        }
        let browser = data::collection(&c, &dictionary, true)?;
        for key in ["cards", "examples", "settings", "works"] {
            assert_eq!(browser[key], full[key]);
        }
        assert_eq!(browser["partialHistory"], true);
        assert_eq!(browser["queuePending"], true);
        assert!(browser.get("instant").is_none());
        assert_eq!(browser["reviews"].as_array().unwrap().len(), 1);
        assert_eq!(browser["reviews"][0]["grade"], 1);
        let history = |p: Value| -> Result<Value> {
            Ok(serde_json::from_str(&data::browser_history(&c, &p)?)?)
        };
        assert_eq!(history(json!({}))?, full["reviews"]);
        // Compact statistics must have the same values as the complete
        // history, including nulls, the original metadata and trash filters.
        for scope in [json!({}), json!({"ids":["c3","c3","c2"]}), json!({"ids":[]})] {
            let original = history(scope.clone())?;
            let mut payload = scope;
            payload["statistics"] = json!(true);
            let projected = history(payload)?;
            let mut actual = projected.as_array().unwrap().clone();
            let mut expected: Vec<Value> = original.as_array().unwrap().iter().map(|r| {
                json!([r["id"],r["card"],r["stamp"],r["grade"],r["duration"],
                    r["due"],r["stability"],r["reviewMeta"]])
            }).collect();
            for rows in [&mut actual, &mut expected] {
                rows.sort_by(|a,b| a[0].as_str().cmp(&b[0].as_str()));
            }
            assert_eq!(actual, expected);
        }
        assert_eq!(history(json!({"ids":[]}))?, json!([]));
        assert!(history(json!({"ids":"c3"})).is_err());
        let subset = history(json!({"ids":["c3","c3","c2"]}))?;
        assert_eq!(subset.as_array().unwrap().len(), 4);
        assert_eq!(subset[0]["reviewMeta"], "{\"deck\":\"空\"}");
        c.execute("DELETE FROM reviews WHERE id='r3'", [])?;
        assert_eq!(history(json!({"ids":["c3"]}))?.as_array().unwrap().len(), 3);
        c.execute("UPDATE cards SET reps=0", [])?;
        c.execute("UPDATE cards SET due=9999999999999 WHERE id='c5'", [])?;
        let only_new = data::dashboard(&c, &Value::Null, true)?;
        assert_eq!(only_new["pending"], false);
        // Suspension, trash, deferral and a future due date each exclude one card.
        assert_eq!(only_new["fresh"], 4);
    }
    std::fs::remove_dir_all(root)?;
    Ok(())
}
