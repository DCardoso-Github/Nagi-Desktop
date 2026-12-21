use super::*;
use sha2::{Digest, Sha256};
use std::{io::Write, process::Stdio};
use tauri::Url;

fn nadeshiko(p: &Value, term: &str) -> Result<Value> {
    let secret = required(p, "token")?.trim();
    ensure!(
        secret.len() < 1024
            && secret
                .bytes()
                .all(|ch| ch.is_ascii_alphanumeric() || b"._~-+/=".contains(&ch)),
        "Chave inválida."
    );
    let body = json!({"query":{"search":term,"exactMatch":true},"take":10});
    // Keep the bearer token out of command line arguments and persisted settings.
    let mut child = media::cmd(if cfg!(windows) { "curl.exe" } else { "curl" })
        .args([
            "-q",
            "--silent",
            "--fail",
            "--max-time",
            "19",
            "--max-filesize",
            "4000000",
            "--proto",
            "=https",
            "--header",
            "@-",
            "--header",
            "Content-Type: application/json",
            "--data-raw",
            &body.to_string(),
            "https://api.nadeshiko.co/v1/search",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    writeln!(
        child.stdin.take().context("Falha na consulta")?,
        "Authorization: Bearer {secret}"
    )?;
    let answer = child.wait_with_output()?;
    ensure!(
        answer.status.success(),
        "Nadeshiko indisponível. Confira sua chave, conexão e limite de consultas."
    );
    Ok(serde_json::from_slice(&answer.stdout)?)
}
pub fn query(root: &Path, p: &Value) -> Result<Value> {
    let term = text(p, "term").trim();
    ensure!(term.chars().count() <= 70, "Use um termo mais curto.");
    match required(p, "op")? {
        "dictionary" => {
            ensure!(!term.is_empty(), "Informe uma palavra.");
            let mut url = Url::parse("https://api.jiten.moe/api/vocabulary/search")?;
            url.query_pairs_mut()
                .append_pair("limit", "12")
                .append_pair("query", term);
            Ok(serde_json::from_slice(&catalog::fetch(
                url.as_str(),
                None,
            )?)?)
        }
        "jiten" => {
            let id = p["id"].as_u64().context("Palavra inválida")?;
            let reading = p["reading"].as_u64().context("Leitura inválida")?;
            let media = p["media"]
                .as_u64()
                .filter(|n| (1..=11).contains(n))
                .context("Mídia inválida")?;
            let url = format!(
                "https://api.jiten.moe/api/vocabulary/{id}/{reading}/random-example-sentences/{media}?take=8"
            );
            Ok(serde_json::from_slice(&catalog::fetch(
                &url,
                Some(json!([])),
            )?)?)
        }
        "nadeshiko" => {
            ensure!(!term.is_empty(), "Informe uma palavra.");
            nadeshiko(p, term)
        }
        "writing" => rows(
            &dict::db(root)?,
            r#"SELECT l.term, l.reading,t.definition,t.dict AS source,t.refid AS ref,json_extract(x.value,'$.text') AS sentence
FROM levels l CROSS JOIN terms t INDEXED BY term_key ON t.term=l.term AND t.reading=l.reading
JOIN term_details d ON d.refid=t.refid
LEFT JOIN preferences p ON p.title=t.dict
CROSS JOIN json_each(d.details,'$.examples') x
WHERE l.level=? AND t.dict LIKE 'JMdict%' AND COALESCE(p.enabled,1)=1 AND t.kind='term'
AND l.term GLOB '*[一-龯]*' AND json_extract(x.value,'$.lang')='ja'
AND instr(json_extract(x.value,'$.text'),l.term)>0
GROUP BY t.refid ORDER BY l.term,l.reading,t.rowid"#,
            [required(p, "level")?],
        ),
        "grammar" => rows(
            &dict::db(root)?,
            "SELECT term,reading,definition,dict AS source,refid AS ref FROM terms t LEFT JOIN preferences p ON p.title=t.dict WHERE kind='grammar' AND t.dict LIKE 'JLPT文法解説まとめ%' AND coalesce(p.enabled,1)=1 ORDER BY term",
            [],
        ),
        _ => bail!("Consulta desconhecida"),
    }
}

fn attachment(root: &Path, s: &str, audio: bool) -> Result<PathBuf> {
    let u = Url::parse(s)?;
    let host = u.host_str().unwrap_or("");
    ensure!(
        u.scheme() == "https"
            && (host == "nadeshiko.co" || host.ends_with(".nadeshiko.co"))
            && u.port().is_none()
            && u.username().is_empty()
            && u.password().is_none(),
        "Mídia fora do domínio Nadeshiko."
    );
    let bytes = catalog::fetch(u.as_str(), None)?;
    let ext = if audio {
        if bytes.starts_with(b"OggS") {
            "ogg"
        } else if bytes.starts_with(b"RIFF") {
            "wav"
        } else if bytes.starts_with(b"ID3") || bytes.starts_with(&[0xff]) {
            "mp3"
        } else if bytes.get(4..8) == Some(b"ftyp") {
            "m4a"
        } else {
            bail!("Áudio indisponível")
        }
    } else if bytes.starts_with(&[255, 216, 255]) {
        "jpg"
    } else if bytes.starts_with(b"\x89PNG") {
        "png"
    } else if bytes.get(8..12) == Some(b"WEBP") {
        "webp"
    } else {
        bail!("Imagem indisponível")
    };
    let file = root
        .join("media")
        .join(format!("nd-{:x}.{ext}", Sha256::digest(&bytes)));
    if !file.is_file() {
        std::fs::write(&file, bytes)?;
    }
    Ok(file)
}
pub fn install(root: &Path, db: &mut Connection, p: &Value) -> Result<Value> {
    let items = p["items"].as_array().context("Escolha os cartões")?;
    ensure!(
        (1..=1000).contains(&items.len()),
        "Escolha de 1 a 1.000 cartões"
    );
    let mut created = 0;
    let mut linked = 0;
    let mut warnings = 0;
    for row in items {
        let mut card = row.clone();
        let title = required(row, "title")?;
        if text(row, "source") == "Nagi" {
            if let Some(usage) = text(row, "ref").strip_prefix("nagi:") {
                if db
                    .prepare("SELECT 1 FROM learning_cards l JOIN cards c ON c.id=l.card WHERE usage=? AND c.deck=?")?
                    .exists([usage,text(row,"deck")])?
                {
                    continue;
                }
            }
        }
        if text(row, "card").is_empty() {
            let matching=db.query_row("SELECT id FROM cards WHERE term=? AND reading=? AND kind=? AND definition=? AND deck=? LIMIT 1",params![text(row,"term"),text(row,"reading"),text(row,"kind"),text(row,"definition"),text(row,"deck")],|r|r.get::<_,String>(0));
            if let Ok(id) = matching {
                if db.prepare("SELECT 1 FROM examples WHERE card=? AND sentence=? AND target=? AND offset16=?")?.exists(params![id,text(row,"sentence"),text(row,"target"),row["offset16"].as_i64().unwrap_or(0)])?{continue}
                card["card"] = json!(id);
            }
        }
        let key = format!("study-{:x}", Sha256::digest(title.as_bytes()));
        db.execute("INSERT OR IGNORE INTO works(id,title,kind,changed,status) VALUES(?,?,'Estudo',?,'Planejada')",params![key,title,stamp()])?;
        card["work"] = json!(key);
        card["lazy"] = json!(items.len() > 1 || p["lazy"] == true);
        for (field, dest, audio) in [
            ("audioUrl", "phraseFile", true),
            ("imageUrl", "imageFile", false),
        ] {
            if items.len() == 1 && !text(row, field).is_empty() {
                match attachment(root, text(row, field), audio) {
                    Ok(file) => card[dest] = json!(file),
                    Err(_) => warnings += 1,
                }
            }
        }
        let result = data::capture(root, db, &card)?;
        if result["created"] == true {
            created += 1
        } else if result["duplicate"] != true {
            linked += 1
        }
    }
    Ok(
        json!({"created":created,"linked":linked,"ignored":items.len()-created-linked,"warnings":warnings}),
    )
}
#[test]
fn importing_twice_preserves_grades() -> Result<()> {
    let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let mut db = data::open(&root)?;
    let payload = json!({"lazy":true,"items":[{"title":"Nagi","term":"空","reading":"そら","sentence":"空が青い","target":"空","definition":"céu","kind":"term","deck":"Vocabulário"}]});
    assert_eq!(install(&root, &mut db, &payload)?["created"], 1);
    db.execute("UPDATE cards SET reps=4", [])?;
    assert_eq!(install(&root, &mut db, &payload)?["ignored"], 1);
    assert_eq!(
        db.query_row("SELECT SUM(reps) FROM cards", [], |r| r.get::<_, i64>(0))?,
        4
    );
    drop(db);
    std::fs::remove_dir_all(root)?;
    Ok(())
}
