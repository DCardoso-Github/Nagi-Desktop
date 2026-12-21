use super::*;
use std::{fs, io::Write};

#[test]
fn kyoushi_errata_preserve_original_fields_and_translation_pairing() {
    let names = [
        "文型",
        "JLPTレベル",
        "例文1",
        "例文1_TL",
        "例文2",
        "例文2_TL",
    ]
    .map(String::from);
    let map = Mapping::guess("kyoushi", &names);
    let invitation = "コンサートのチケットをもらったんですが、一緒に見ませんか。";
    let mut data = fields::split(&format!(
        "〜なくてもいい\x1fN5\x1f{invitation}\x1f\x1f書かなくていい。\x1fNão precisa escrever."
    ));
    let lesson = fields::convert(&names, &data, &map).unwrap();
    assert_eq!(lesson.examples.len(), 1);
    assert_eq!(lesson.examples[0].translation, "Não precisa escrever.");
    assert_eq!(lesson.examples[0].target, "なくていい");
    assert_eq!(data[2].original, invitation);
    data[0].text = "〜ませんか".into();
    let invitation_lesson = fields::convert(&names, &data, &map).unwrap();
    assert_eq!(invitation_lesson.examples[0].target, "ませんか");

    let typo =
        fields::split("〜もかまわず\x1fN2\x1f父は服が汚れるのもかまらず、公園で犬と遊んでいる。");
    let fixed = fields::convert(&names, &typo, &map).unwrap();
    assert_eq!(fixed.examples[0].target, "もかまわず");
    assert!(typo[2].original.contains("もかまらず"));
}

#[test]
#[ignore = "Uses local deck files in Baralhos and an isolated profile"]
fn full_packages() -> Result<()> {
    let root = PathBuf::from(std::env::var_os("NAGI_APKG_TEST").context("NAGI_APKG_TEST")?);
    ensure!(!root.exists(), "Use a fresh test directory");
    let mut c = data::open(&root)?;
    let mut total = 0;
    for (name, count) in [
        ("Ankidrone Essentials V9", 7718),
        ("Nihongo Kyoushi", 447),
        ("Kanken 1", 2590),
        ("Kanken 2", 1621),
    ] {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("Baralhos")
            .join(format!("{name}.apkg"));
        let p = default_selection(&root, &mut c, &path)?;
        let result = run(&root, &mut c, &p, None)?;
        println!("{name} {result}");
        assert_eq!(result["unmarked"], 0, "{name}");
        assert_eq!(result["missing"], 0, "{name}");
        assert_eq!(
            result["created"].as_i64().unwrap()
                + result["linked"].as_i64().unwrap()
                + result["duplicate"].as_i64().unwrap(),
            count
        );
        let second = run(&root, &mut c, &p, None)?;
        assert_eq!(second["duplicate"], count);
        total += count;
    }
    println!("Total {total}");
    assert_eq!(
        c.query_row(
            "SELECT count(*) FROM cards WHERE deck LIKE 'Nagi · Vocabulário::%'",
            [],
            |r| r.get::<_, i32>(0)
        )?,
        7551
    );
    assert_eq!(
        c.query_row(
            "SELECT count(*) FROM cards WHERE deck LIKE 'Nagi · Gramática::%'",
            [],
            |r| r.get::<_, i32>(0)
        )?,
        434
    );
    assert_eq!(c.query_row("SELECT count(*) FROM examples e JOIN cards c ON e.card=c.id JOIN works w ON w.id=e.work WHERE c.deck<>w.title", [], |r|r.get::<_,i32>(0))?,0);
    assert_eq!(
        c.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))?,
        "ok"
    );
    assert_eq!(
        c.query_row("SELECT count(*) FROM reviews", [], |r| r.get::<_, i32>(0))?,
        0
    );
    Ok(())
}
fn fixture(path: &Path, bad: bool) -> Result<()> {
    let source = path.with_extension("sqlite");
    let db = Connection::open(&source)?;
    db.execute_batch("CREATE TABLE notes(id,mid,guid,tags,flds);CREATE TABLE cards(id,nid,did,odid);CREATE TABLE col(models,decks);
        INSERT INTO cards VALUES(10,1,2,0),(11,1,2,0),(12,2,2,0);")?;
    let names = [
        "Expression",
        "ExpressionReading",
        "MainDefinition",
        "Sentence",
        "ExpressionAudio",
        "Picture",
        "SentenceAudio",
        "SentenceTranslation",
        "Sentence2",
        "DefinitionPicture",
    ];
    let fields = names
        .iter()
        .enumerate()
        .map(|(i, n)| json!({"name":n,"ord":i}))
        .collect::<Vec<_>>();
    db.execute(
        "INSERT INTO col VALUES(?,?)",
        params![
            json!({"3":{"name":"Kiku","flds":fields}}).to_string(),
            r#"{"2":{"name":"N5::A"}}"#
        ],
    )?;
    for i in 1..=2 {
        let f = format!(
            "海\x1fうみ\x1fmar\x1f🌊海が青い。\x1f[sound:u.mp3]\x1f<img src=\"a%20b.png\">\x1f[sound:s.mp3]\x1fO mar é azul.\x1f海が好き。\x1f<img src='../m.png'>"
        );
        db.execute(
            "INSERT INTO notes VALUES(?,3,?,'mar',?)",
            params![
                i,
                if bad && i == 2 {
                    String::new()
                } else {
                    format!("item{i}")
                },
                f
            ],
        )?;
    }
    drop(db);
    let mut z = zip::ZipWriter::new(fs::File::create_new(path)?);
    for (n, b) in [
        ("collection.anki2", fs::read(source)?),
        (
            "media",
            br#"{"0":"u.mp3","1":"s.mp3","2":"a b.png","3":"../m.png"}"#.to_vec(),
        ),
        ("0", b"ID3word".to_vec()),
        ("1", b"ID3sentence".to_vec()),
        ("2", b"\x89PNG\r\n\x1a\n1".to_vec()),
        ("3", b"\x89PNG\r\n\x1a\n2".to_vec()),
    ] {
        z.start_file(n, zip::write::SimpleFileOptions::default())?;
        z.write_all(&b)?;
    }
    z.finish()?;
    Ok(())
}
#[test]
fn legacy_atomic_idempotent_and_safe_paths() -> Result<()> {
    let root = std::env::temp_dir().join(Uuid::new_v4().to_string());
    let mut c = data::open(&root)?;
    let path = root.join("demo.apkg");
    fixture(&path, false)?;
    let p = default_selection(&root, &mut c, &path)?;
    assert!(
        run(
            &root,
            &mut c,
            &json!({"op":"import","path":path,"key":"changed"}),
            None
        )
        .is_err()
    );
    let stats = run(&root, &mut c, &p, None)?;
    assert_eq!(stats["created"], 1);
    assert_eq!(stats["linked"], 1);
    assert_eq!(stats["media"], 4);
    assert!(!root.join("m.png").exists());
    assert_eq!(stats["examples"], 2);
    assert_eq!(c.query_row("SELECT count(*) FROM examples e JOIN anki_context a ON a.example=e.id WHERE e.offset16=2 AND translation='O mar é azul.' AND e.voice<>'' AND e.image<>''",[],|r|r.get::<_,i32>(0))?,1);
    c.execute("UPDATE cards SET definition='edited',reps=9", [])?;
    assert_eq!(run(&root, &mut c, &p, None)?["duplicate"], 2);
    assert_eq!(
        c.query_row(
            "SELECT reps FROM cards WHERE definition='edited'",
            [],
            |r| r.get::<_, i32>(0)
        )?,
        9
    );
    drop(c);
    let tmp = root.join("fail");
    let mut failed = data::open(&tmp)?;
    let path = tmp.join("bad.apkg");
    fixture(&path, true)?;
    let plan = default_selection(&tmp, &mut failed, &path)?;
    assert!(run(&tmp, &mut failed, &plan, None).is_err());
    assert_eq!(fs::read_dir(tmp.join("media"))?.count(), 0);
    assert_eq!(
        failed.query_row("SELECT count(*) FROM cards", [], |r| r.get::<_, i32>(0))?,
        0
    );
    drop(failed);
    fs::remove_dir_all(root)?;
    Ok(())
}

#[test]
fn kiku_groups_belong_together_even_with_missing_media() {
    let names = [
        "Expression",
        "ExpressionReading",
        "MainDefinition",
        "Sentence",
        "SentenceAudio",
        "Picture",
        "SentenceTranslation",
        "RelatedExpression",
    ]
    .map(String::from);
    let fields=fields::split(&[
    "弱点","じゃくてん","弱いところ",
    r#"<span data-group-id="10">心の<b>弱点</b>。</span><span data-group-id="21">敵の弱点。</span>自分の弱点。"#,
    r#"[sound:base.wav]<span data-group-id="21">[sound:b.wav]</span>"#,
    r#"<img data-group-id="10" src="a.jpg"><img src="base.jpg"><img data-group-id="21" src="b.jpg">"#,
    r#"<span data-group-id="21">inimigo</span><span data-group-id="10">coração</span>"#,
    "欠点、短所"
 ].join("\x1f"));
    let map = Mapping::guess("Kiku", &names);
    let lesson = fields::convert(&names, &fields, &map).unwrap();
    let v = lesson.examples;
    assert_eq!(lesson.related, "欠点、短所");
    assert_eq!(v.len(), 3);
    assert_eq!(
        (
            v[0].group,
            v[0].sentence.as_str(),
            v[0].voice.as_str(),
            v[0].image.as_str(),
            v[0].translation.as_str()
        ),
        (21, "敵の弱点。", "b.wav", "b.jpg", "inimigo")
    );
    assert_eq!(
        (
            v[1].group,
            v[1].target.as_str(),
            v[1].voice.as_str(),
            v[1].image.as_str()
        ),
        (10, "弱点", "", "a.jpg")
    );
    assert_eq!(
        (
            v[2].group,
            v[2].voice.as_str(),
            v[2].image.as_str(),
            v[2].translation.as_str()
        ),
        (0, "base.wav", "base.jpg", "")
    );
    assert_eq!(fields[5].images.len(), 3);
}
