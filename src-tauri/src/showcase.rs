//! A demo always runs in its own process and app data subdirectory.
//! Never populate the user's collection, including on a second launch.
use super::*;

const DAY: i64 = 86_400_000;
const SHELF: [(&str, &str, &str, &str, i64, i64); 14] = [
    (
        "sample-0",
        "蛍の剣",
        "A espada dos vaga-lumes",
        "Anime",
        7,
        12,
    ),
    (
        "sample-1",
        "桜の駅",
        "A estação das cerejeiras",
        "Mangá",
        3,
        8,
    ),
    ("sample-6", "空のラジオ", "Rádio céu azul", "Escuta", 17, 30),
    (
        "sample-2",
        "東京零時",
        "Tóquio à meia-noite",
        "Série",
        4,
        10,
    ),
    (
        "sample-4",
        "雨の日の本屋",
        "A livraria dos dias de chuva",
        "Novel",
        6,
        14,
    ),
    ("sample-5", "最後の矢", "A última flecha", "Mangá", 5, 18),
    (
        "sample-3",
        "屋上の旋律",
        "Melodia no terraço",
        "Filme",
        1,
        1,
    ),
    (
        "sample-7",
        "海の向こう",
        "Do outro lado do mar",
        "Escuta",
        8,
        16,
    ),
    (
        "sample-8",
        "狐の約束",
        "A promessa da raposa",
        "Anime",
        12,
        12,
    ),
    ("sample-9", "雪国の旅", "Viagem pelas neves", "Novel", 7, 11),
    ("sample-10", "夏の記憶", "Memórias de verão", "Mangá", 4, 4),
    ("sample-11", "緑の風", "O vento verde", "Filme", 0, 1),
    (
        "clip",
        "海辺の朝 ・ 映像",
        "Manhã à beira-mar · Vídeo",
        "Vídeo",
        0,
        1,
    ),
    (
        "voice",
        "海辺の朝 ・ 朗読",
        "Manhã à beira-mar · Narração",
        "Escuta",
        0,
        1,
    ),
];

pub fn seed(root: &Path) -> Result<()> {
    let mut db = data::open(root)?;
    let model = "sm113_weights.int8.bin";
    if let Some(source) = root
        .parent()
        .map(|p| p.join("srs").join(model))
        .filter(|p| p.is_file())
    {
        if !root.join("srs").join(model).exists() {
            std::fs::create_dir_all(root.join("srs"))?;
            std::fs::copy(source, root.join("srs").join(model))?;
        }
    }
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    if tx
        .prepare("SELECT 1 FROM settings WHERE key='showcase'")?
        .exists([])?
    {
        return Ok(());
    }
    let now = stamp();
    let media = root.join("media");
    for (name, bytes) in [
        (
            "sample.mp4",
            include_bytes!("../../scripts/fixtures/Umibe.mp4").as_slice(),
        ),
        (
            "sample.wav",
            include_bytes!("../../scripts/fixtures/Umibe.wav").as_slice(),
        ),
        (
            "sample.srt",
            include_bytes!("../../scripts/fixtures/Umibe.srt").as_slice(),
        ),
    ] {
        std::fs::write(media.join(name), bytes)?;
    }
    for (i, (id, title, alt, kind, n, total)) in SHELF.into_iter().enumerate() {
        let unit = match kind {
            "Anime" | "Série" => "episódios",
            "Mangá" => "volumes",
            "Filme" | "Vídeo" => "filmes",
            "Novel" if !id.starts_with("sample-") => "frases",
            _ => "capítulos",
        };
        let status = if n == total {
            "Concluída"
        } else if n == 0 {
            "Planejada"
        } else if i == 8 {
            "Pausada"
        } else {
            "Em andamento"
        };
        let mut path = String::new();
        let mut subtitle = String::new();
        if id == "clip" || id == "voice" {
            path = media
                .join(if id == "clip" {
                    "sample.mp4"
                } else {
                    "sample.wav"
                })
                .to_string_lossy()
                .into_owned();
            subtitle = media.join("sample.srt").to_string_lossy().into_owned();
        }
        tx.execute("INSERT INTO works(id,title,kind,changed,status,position,path,subtitle) VALUES(?,?,?,?,?,?,?,?)",params![id,title,kind,now-i as i64*2400000,status,if unit=="frases"{n.saturating_sub(1).max(0)}else{0},path,subtitle])?;
        tx.execute(
            "INSERT INTO tracking VALUES(?,?,?,?,?,?)",
            params![id, n, total, unit, if n == total { 9 } else { 0 }, ""],
        )?;
        tx.execute(
            "INSERT INTO catalog VALUES(?,?,?,?)",
            params![
                id,
                id,
                alt,
                json!({"alt":alt,"provider":"Nagi","year":2026-i%7}).to_string()
            ],
        )?;
        tx.execute(
            "INSERT INTO shelves VALUES(?,?)",
            params![id, ["Favoritos", "Clube do livro", "Fim de semana"][i % 3]],
        )?;
    }
    let mut lex = dict::db(root)?;
    let dt = lex.transaction()?;
    dt.execute("DELETE FROM terms WHERE dict='Nagi • Japonês'", [])?;
    let mut size = 0;
    for (index, line) in include_str!("../../src/lessons.txt").lines().enumerate() {
        let fields: Vec<_> = line.split('|').collect();
        let &[level, term, kana, definition, sentence, usage] = fields.as_slice() else {
            bail!("Lição inválida")
        };
        let grammar = kana == "*";
        let reading = if grammar { term } else { kana };
        let kind = if grammar { "grammar" } else { "term" };
        let key = format!("nagi:{usage}");
        if !grammar {
            dt.execute(
                "INSERT OR IGNORE INTO levels VALUES(?,?,?)",
                params![term, reading, level],
            )?;
        }
        dt.execute(
            "INSERT INTO terms VALUES(?,?,?,'Nagi • Japonês',?,1,?)",
            params![
                term,
                reading,
                format!("{definition} · JLPT {level}"),
                key,
                kind
            ],
        )?;
        size += 1;
        let i = index as i64;
        if i % 9 == 7 || (level == "N1" && i % 2 == 0) {
            continue;
        }
        let reps = if i % 6 == 0 {
            0
        } else if (level == "N5" || level == "N4") && i % 4 != 0 || i % 3 == 1 {
            5
        } else {
            2
        };
        let work = SHELF[1 + index % 11].0;
        let last = if reps > 0 {
            now - (i % 8) * DAY - 60000 * i
        } else {
            0
        };
        let due = if reps == 0 {
            0
        } else {
            last + if reps == 5 { 30 * DAY } else { 4 * DAY }
        };
        let stability = if reps == 5 { 32.0 } else { 4.0 };
        let created = now - (40 + i % 20) * DAY;
        let deck = if grammar {
            "Gramática em contexto"
        } else {
            match index % 3 {
                0 => "Animes e filmes",
                1 => "Leituras",
                _ => "Escuta diária",
            }
        };
        tx.execute("INSERT INTO cards(id,sense,term,reading,definition,source,created,word_audio,word_synth,deck,kind,due,last_review,stability,difficulty,fast,reps) VALUES(?1,?1,?2,?3,?4,'Nagi • Japonês',?5,'',0,?6,?7,?8,?9,?10,?11,?12,?13)",params![key,term,reading,definition,created,deck,kind,due,last,(reps>0).then_some(stability),(reps>0).then_some(5.),(reps>0).then_some(1.),reps])?;
        tx.execute("INSERT INTO tags VALUES(?,?)", params![key, level])?;
        let offset = sentence
            .split_once(term)
            .context("Frase sem destaque")?
            .0
            .encode_utf16()
            .count();
        tx.execute(
            "INSERT INTO examples VALUES(?1,?1,?2,?3,?4,?5,0,'','',0,?6)",
            params![key, work, sentence, term, offset as i64, created],
        )?;
        for j in 0..reps {
            let at = last - [0, 2, 6, 13, 21][j as usize] * DAY;
            tx.execute(
                "INSERT INTO reviews VALUES(?,?,?,?,4200,?,?,?,?,?)",
                params![
                    format!("{key}-{j}"),
                    key,
                    at,
                    if j > 0 && (j + i) % 6 == 0 { 1 } else { 3 },
                    if j == 0 { (due - at) / DAY } else { 2 },
                    if j == 0 { due } else { at + 2 * DAY },
                    stability,
                    5.,
                    1.
                ],
            )?;
        }
    }
    dt.execute(
        "INSERT OR REPLACE INTO packages VALUES('Nagi • Japonês','1',?,?)",
        params![size, now],
    )?;
    dt.commit()?;
    for i in 0..91 {
        if i > 8 && (i % 6 == 2 || i % 11 == 1) {
            continue;
        }
        tx.execute(
            "INSERT INTO sessions VALUES(?,?,?,?,?,0)",
            params![
                format!("day-{i}"),
                SHELF[i as usize % 11].0,
                now - i * DAY,
                60 * (37 + i * 19 % 47),
                "Imersão de demonstração"
            ],
        )?;
    }
    tx.execute_batch(
        "INSERT INTO settings VALUES('showcase','1'),('jlpt-target','N3'),('minutes','60');",
    )?;
    tx.commit()?;
    Ok(())
}
#[test]
fn independent_idempotent_demo() -> Result<()> {
    let parent = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let root = parent.join("demo");
    seed(&root)?;
    seed(&root)?;
    let data = data::snapshot(&data::open(&root)?, &dict::db(&root)?)?;
    assert_eq!(data["works"].as_array().unwrap().len(), 14);
    assert_eq!(data["levels"].as_array().unwrap().len(), 5);
    assert!(data["cards"].as_array().unwrap().len() > 70);
    assert!(!parent.join("study.sqlite").exists());
    std::fs::remove_dir_all(parent)?;
    Ok(())
}
