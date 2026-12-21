use super::*;
use rusqlite::OptionalExtension;
use std::fs;

pub(super) const AUDIO: &[&str] = &["mp3", "wav", "flac", "m4a", "m4b", "ogg", "opus", "aac"];
pub fn attachment(c: &Connection, work: &str) -> Result<Option<String>> {
    Ok(
        c.query_row("SELECT path FROM narration WHERE work=?", [work], |r| {
            r.get(0)
        })
        .optional()?,
    )
}
pub fn attach(c: &Connection, p: &Value, app: Option<&tauri::AppHandle>) -> Result<Value> {
    let key = required(p, "work")?;
    let track = media::verify_file(required(p, "path")?, AUDIO)?;
    let (path, kind, _) = data::work(c, key)?;
    ensure!(
        kind == "Novel" || kind == "Escuta",
        "Escolha um livro ou áudio"
    );
    let mut track = track;
    if kind == "Novel" {
        if attachment(c, key)?.as_deref() != Some(required(p, "path")?) {
            let tx = c.unchecked_transaction()?;
            library::pin_narration(&tx, key, required(p, "path")?)?;
            tx.commit()?;
            track = attachment(c, key)?.context("Narração ausente")?.into();
        }
    } else {
        ensure!(path == text(p, "path"), "Use o arquivo de áudio aberto");
    }
    if let Some(a) = app {
        a.asset_protocol_scope().allow_file(&track)?;
    }
    Ok(json!(track))
}
pub fn pauses(c: &Connection, p: &Value) -> Result<Value> {
    let key = required(p, "work")?;
    let (base, kind, _) = data::work(c, key)?;
    let path = if kind == "Novel" {
        attachment(c, key)?.context("Vincule uma narração")?
    } else {
        base
    };
    let f = media::verify_file(&path, AUDIO)?;
    let res = media::cmd("ffmpeg")
        .args(["-nostdin", "-hide_banner", "-nostats", "-i"])
        .arg(f)
        .args([
            "-vn",
            "-af",
            "silencedetect=noise=-38dB:d=0.27",
            "-f",
            "null",
            "-",
        ])
        .output()
        .context("FFmpeg indisponível")?;
    ensure!(res.status.success(), "Não foi possível analisar o áudio.");
    let mut gaps = vec![];
    let mut start = None;
    for line in String::from_utf8_lossy(&res.stderr).lines() {
        let read = |key: &str| {
            line.split_once(key)?
                .1
                .split_whitespace()
                .next()?
                .parse::<f64>()
                .ok()
        };
        if let Some(s) = read("silence_start:") {
            start = Some(s)
        }
        if let Some(e) = read("silence_end:") {
            if let Some(s) = start.take() {
                if e > s {
                    gaps.push([s, e])
                }
            }
        }
    }
    Ok(json!(gaps))
}
pub fn note(c: &mut Connection, p: &Value) -> Result<Value> {
    let work = required(p, "work")?;
    let field = required(p, "field")?;
    ensure!(
        matches!(field, "sync" | "marks" | "ocr" | "advanced" | "reading"),
        "Campo inválido"
    );
    let data = p["value"].to_string();
    ensure!(data.len() <= 32_000_000, "Anotação muito extensa");
    let tx = c.transaction()?;
    tx.execute(
        "INSERT OR REPLACE INTO annotations VALUES (?,?,?)",
        params![work, field, data],
    )?;
    if field == "sync" {
        tx.execute("UPDATE jobs SET revision=revision+1,state='queued' WHERE work IN (SELECT listening FROM chapter_sets WHERE book=?)",[work])?;
        tx.execute(
            "DELETE FROM annotations WHERE work=? AND field IN ('syncOrigin','syncMeta')",
            [work],
        )?;
        // A manual save never restores syncOrigin. Retain any remaining
        // estimates so another pass can target them without moving user edits.
        if let Some(ids) = p["inferred"].as_array().filter(|ids| !ids.is_empty()) {
            let rows = p["value"].as_array().context("Faltam os intervalos.")?;
            ensure!(
                ids.len() <= rows.len()
                    && ids
                        .iter()
                        .all(|i| i.as_u64().is_some_and(|n| n < rows.len() as u64)),
                "Índices de tempo inválidos."
            );
            let meta = json!({"engine":"Manual","manual":true,"check":[],"inferred":ids});
            tx.execute(
                "INSERT INTO annotations VALUES (?,'syncMeta',?)",
                params![work, meta.to_string()],
            )?;
        }
    }
    if matches!(field, "sync" | "ocr") {
        tx.execute("UPDATE jobs SET revision=revision+1,state='queued',done=0,total=0,detail='' WHERE work=?",[work])?;
    }
    event(&tx, "annotation", work, &json!({"field":field}))?;
    tx.commit()?;
    Ok(json!(true))
}
pub fn file_text(p: &Value, app: Option<&tauri::AppHandle>) -> Result<Value> {
    let path = media::verify_file(required(p, "path")?, &["epub", "txt", "srt", "vtt", "ass"])?;
    if path
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("epub"))
    {
        if let Some(a) = app {
            a.asset_protocol_scope().allow_file(&path)?;
        }
        Ok(json!({"path":path}))
    } else {
        Ok(json!({"content":media::timed_text(&path)?}))
    }
}
pub fn export(p: &Value) -> Result<Value> {
    use std::io::Write;
    let path = Path::new(required(p, "path")?);
    ensure!(
        path.is_absolute()
            && path
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("srt") || s.eq_ignore_ascii_case("vtt")),
        "Selecione um arquivo .srt ou .vtt"
    );
    let mut file =
        fs::File::create_new(path).context("Escolha um novo nome disponível para a legenda.")?;
    file.write_all(required(p, "content")?.as_bytes())?;
    Ok(json!(true))
}
