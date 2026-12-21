use super::*;

#[test]
fn natural_chapter_order() {
    let mut parts = ["Part 10", "Part ２", "Part 1"];
    parts.sort_by_key(|s| natural(s));
    assert_eq!(parts, ["Part 1", "Part ２", "Part 10"]);
    assert_eq!(chapter_number("第二十三章"), Some(23));
    assert_eq!(chapter_number("第百二話"), Some(102));
    assert_eq!(chapter_number("序章"), Some(0));
    assert!(chapter_number("あとがき") > chapter_number("第十一章"));
}
fn track(p: &Path, disc: u32, n: u32) -> Result<()> {
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/fixtures/Umibe.wav");
    let result = media::cmd("ffmpeg")
        .args(["-nostdin", "-v", "error", "-i"])
        .arg(source)
        .args([
            "-t",
            "0.75",
            "-metadata",
            &format!("disc={disc}/2"),
            "-metadata",
            &format!("track={n}/10"),
            "-metadata",
            "album=海辺の朝",
        ])
        .arg(p)
        .status()?;
    ensure!(result.success(), "Falha ao criar áudio de teste");
    Ok(())
}
#[test]
fn groups_discs_publishes_once_and_keeps_position_on_reorder() -> Result<()> {
    let dir = std::env::temp_dir().join("nagi-test").join(id());
    let root = dir.join("profile");
    let folder = dir.join("books");
    let dir = folder.join("海辺の朝");
    fs::create_dir_all(&dir)?;
    let mut db = data::open(&root)?;
    action(&root, &mut db, &json!({"op":"watch","path":folder}), None)?;
    fs::write(folder.join("海辺の朝.txt"), "朝、海のそばを歩いた。")?;
    let a = dir.join("z.flac");
    let b = dir.join("a.flac");
    let d = dir.join("m.flac");
    track(&a, 1, 1)?;
    track(&b, 1, 2)?;
    track(&d, 2, 1)?;
    let file_hash = fingerprint(&b)?;
    for t in [0, 3000, 6000] {
        scan(&mut db, t)?;
    }
    let job = next(&mut db)?;
    let key = required(&job, "work")?;
    prepare(&root, &mut db, key, job["revision"].as_i64().unwrap())?;
    let sequence = list(&db, key)?;
    assert_eq!(sequence[0]["path"], json!(a));
    assert_eq!(sequence[1]["path"], json!(b));
    assert_eq!(sequence[2]["path"], json!(d));
    assert_eq!(sequence[2]["start"], 1.5);
    let listen: String = db.query_row(
        "SELECT listening FROM chapter_sets WHERE book=?",
        [key],
        |r| r.get(0),
    )?;
    let (file, k, _) = data::work(&db, &listen)?;
    assert_eq!(k, "Escuta");
    assert_eq!(study::attachment(&db, key)?.as_deref(), Some(file.as_str()));
    assert_eq!(rows(&db, "SELECT count(*) n FROM works", [])?[0]["n"], 2);
    let changed = dir.join("missing.tmp");
    fs::rename(&b, &changed)?;
    scan(&mut db, 9000)?;
    assert_eq!(list(&db, key)?, sequence);
    assert!(
        text(
            &rows(&db, "SELECT warning FROM chapter_sets", [])?[0],
            "warning"
        )
        .contains("ausente")
    );
    fs::rename(&changed, &b)?;
    scan(&mut db, 12000)?;
    assert_eq!(
        rows(&db, "SELECT warning FROM chapter_sets", [])?[0]["warning"],
        ""
    );
    fs::write(
        b.with_extension("ja.srt"),
        "1\n00:00:00,100 --> 00:00:00,450\n海\n",
    )?;
    for t in [15000, 18000] {
        scan(&mut db, t)?;
    }
    let revision: i64 = db.query_row("SELECT revision FROM jobs WHERE work=?", [key], |r| {
        r.get(0)
    })?;
    db.execute("UPDATE jobs SET state='running' WHERE work=?", [key])?;
    prepare(&root, &mut db, key, revision)?;
    assert_eq!(data::work(&db, &listen)?.0, file);
    assert_eq!(subtitles(&db, key)?[0]["start"], 0.75);
    db.execute("UPDATE works SET position=1.0 WHERE id=?", [&listen])?;
    select(&mut db, &json!({"work":key,"paths":[d,a,b]}))?;
    db.execute("UPDATE jobs SET state='running' WHERE work=?", [key])?;
    prepare(&root, &mut db, key, revision + 1)?;
    assert_eq!(list(&db, &listen)?[0]["path"], json!(d));
    assert_eq!(
        rows(&db, "SELECT position FROM works WHERE id=?", [&listen])?[0]["position"],
        1.75
    );
    assert_eq!(file_hash, fingerprint(&b)?);
    assert!(select(&mut db, &json!({"work":key,"paths":[a,a]})).is_err());
    study::note(
        &mut db,
        &json!({"work":key,"field":"sync","value":[{"body":"朝","s":0,"e":0.5}]}),
    )?;
    assert!(select(&mut db, &json!({"work":key,"paths":[b,d,a]})).is_err());
    Ok(())
}
#[test]
fn multiple_books_do_not_claim_loose_chapters() -> Result<()> {
    let folder = std::env::temp_dir().join("nagi-test").join(id());
    fs::create_dir_all(&folder)?;
    for name in ["朝.txt", "夜.txt", "01.wav", "02.wav"] {
        fs::write(folder.join(name), "test")?;
    }
    assert!(candidates(&folder.join("朝.txt"), false).is_empty());
    for n in ["夜 - 2.wav", "夜 - 10.wav"] {
        fs::write(folder.join(n), "test")?;
    }
    assert_eq!(candidates(&folder.join("夜.txt"), false).len(), 2);
    Ok(())
}
#[test]
fn standalone_audio_reuses_import_and_respects_manual_metadata() -> Result<()> {
    let root = std::env::temp_dir().join("nagi-test").join(id());
    let mut db = data::open(&root)?;
    let a = root.join("part1.flac");
    let b = root.join("part2.flac");
    track(&a, 1, 1)?;
    track(&b, 1, 2)?;
    let payload = json!({"paths":[a,b],"title":"Voz"});
    let first = standalone(&root, &mut db, &payload)?;
    assert_eq!(standalone(&root, &mut db, &payload)?, first);
    let work = first.as_str().unwrap();
    assert_eq!(list(&db, work)?[1]["start"], 0.75);
    let mut entry = json!({"op":"save","work":work,"local":{"title":"Voz"},"result":{"title":"Obra","key":"sample:1"},"state":"manual","suggestions":[]});
    catalog::identify(&root, &mut db, &entry, None)?;
    entry["state"] = json!("local");
    assert_eq!(catalog::identify(&root, &mut db, &entry, None)?, false);
    // Search is enabled for fresh imports. Explicit offline mode must still
    // reject it locally, including when a previously matched work is edited.
    db.execute(
        "INSERT OR REPLACE INTO settings(key,value) VALUES ('identifyOnline','no')",
        [],
    )?;
    assert!(
        catalog::identify(
            &root,
            &mut db,
            &json!({"op":"search","work":work,"query":"test","provider":"Anime"}),
            None
        )
        .is_err()
    );
    assert_eq!(
        rows(
            &db,
            "SELECT state FROM identifications WHERE work=?",
            [work]
        )?[0]["state"],
        "manual"
    );
    Ok(())
}
