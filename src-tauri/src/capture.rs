//! Durable receipts and media staging for reader capture operations.
use super::*;
use rusqlite::OptionalExtension;
use sha2::{Digest, Sha256};
use std::fs;

pub const SCHEMA: &str = "
 CREATE TABLE IF NOT EXISTS capture_receipts (
    operation TEXT PRIMARY KEY, request TEXT NOT NULL,
    example TEXT NOT NULL REFERENCES examples(id) ON DELETE CASCADE,
    result TEXT NOT NULL, origin TEXT
 );
 CREATE INDEX IF NOT EXISTS capture_example ON capture_receipts(example);";

// Keep the external clock in seconds, matching mpv, HTMLMediaElement and FFmpeg.
// Check independently of the UI so that a stale or partial selection never
// produces a silently different excerpt.
fn seconds(v: &Value, key: &str) -> Result<f64> {
    v[key]
        .as_f64()
        .filter(|n| n.is_finite())
        .context("Tempo de recorte inválido.")
}

fn validate_clip(p: &Value) -> Result<()> {
    let clip = &p["clip"];
    if clip.is_null() {
        return Ok(());
    }
    let lines = clip["lines"]
        .as_array()
        .context("Falas do recorte ausentes.")?;
    ensure!(
        !lines.is_empty() && clip["first"].as_u64().is_some(),
        "Seleção de falas inválida."
    );
    let lead = seconds(clip, "lead")?;
    let tail = seconds(clip, "tail")?;
    let shift = seconds(clip, "delay")?;
    ensure!(
        (0.0..=10.).contains(&lead) && (0.0..=10.).contains(&tail),
        "Margens inválidas."
    );
    let mut first = f64::INFINITY;
    let mut last = 0.0f64;
    for line in lines {
        let s = seconds(line, "s")?;
        let e = seconds(line, "e")?;
        ensure!(e > s && line["body"].is_string(), "Fala inválida.");
        first = first.min(s);
        last = last.max(e);
    }
    let start = seconds(clip, "start")?;
    let end = seconds(clip, "end")?;
    let duration = if clip["duration"].is_null() {
        f64::INFINITY
    } else {
        seconds(clip, "duration")?
    };
    ensure!(
        start >= 0.
            && end > start
            && end - start <= 90.
            && (start - (first + shift - lead).max(0.)).abs() < 1e-6
            && (end - (last + shift + tail).min(duration)).abs() < 1e-6
            && p["audio"].as_u64().is_some()
            && p["audio"] == clip["track"],
        "Confira a faixa, a sincronização e o limite de 90 segundos do recorte."
    );
    if !clip["frame"].is_null() {
        ensure!(
            (start..=end).contains(&seconds(clip, "frame")?),
            "Quadro fora do recorte."
        );
    }
    Ok(())
}

// Each invocation prepares media in its own subdirectory. The existing
// card_media transaction copies assets to their final names before COMMIT.
// Returning early (including on a concurrent replay) drops only this stage.
pub struct Stage(PathBuf);
impl Stage {
    pub fn new(root: &Path) -> Result<Self> {
        let parent = root.join("media");
        fs::create_dir_all(&parent)?;
        card_media::normal(&parent)?;
        let dir = parent.join(format!(".clip-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir(&dir)?;
        Ok(Self(dir))
    }
    pub fn root(&self) -> &Path {
        &self.0
    }
}
impl Drop for Stage {
    fn drop(&mut self) {
        let media = self.0.join("media");
        if card_media::normal(&self.0).is_ok() && card_media::normal(&media).is_ok() {
            if let Ok(files) = fs::read_dir(&media) {
                for file in files.flatten() {
                    if file.file_type().is_ok_and(|kind| kind.is_file()) {
                        let _ = fs::remove_file(file.path());
                    }
                }
            }
            let _ = fs::remove_dir(&media);
        }
        let _ = fs::remove_dir(&self.0);
    }
}

pub struct Request {
    key: String,
    fingerprint: String,
}
impl Request {
    pub fn parse(p: &Value) -> Result<Self> {
        validate_clip(p)?;
        let key = text(p, "captureId");
        if key.is_empty() {
            ensure!(p["clip"].is_null(), "Identificação da captura ausente.");
            return Ok(Self {
                key: String::new(),
                fingerprint: String::new(),
            });
        }
        ensure!(
            uuid::Uuid::parse_str(key).is_ok(),
            "Identificação de captura inválida."
        );
        Ok(Self {
            key: key.to_owned(),
            fingerprint: format!("{:x}", Sha256::digest(serde_json::to_vec(p)?)),
        })
    }
    pub fn replay(&self, c: &Connection) -> Result<Option<Value>> {
        if self.key.is_empty() {
            return Ok(None);
        }
        let row: Option<(String, String)> = c
            .query_row(
                "SELECT request,result FROM capture_receipts WHERE operation=?",
                [&self.key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((fingerprint, result)) = row else {
            return Ok(None);
        };
        ensure!(
            fingerprint == self.fingerprint,
            "Esta captura já foi salva com outros dados. Confira o exemplo antes de editar."
        );
        let mut value: Value = serde_json::from_str(&result)?;
        value["replayed"] = json!(true);
        Ok(Some(value))
    }
    pub fn save(&self, c: &Connection, p: &Value, result: &Value) -> Result<()> {
        if self.key.is_empty() {
            return Ok(());
        }
        let origin = if p["clip"].is_object() {
            let mut clip = p["clip"].clone();
            clip["customAudio"] = json!(!text(p, "phraseFile").is_empty());
            if !text(p, "imageFile").is_empty() {
                clip["frame"] = Value::Null;
            }
            Some(clip.to_string())
        } else {
            None
        };
        c.execute("INSERT INTO capture_receipts(operation,request,example,result,origin) VALUES(?,?,?,?,?)",
            params![self.key,self.fingerprint,required(result,"example")?,result.to_string(),origin])?;
        Ok(())
    }
}

pub fn details(c: &Connection, p: &Value) -> Result<Value> {
    let data: Option<String> = c
        .query_row(
            "SELECT origin FROM capture_receipts WHERE example=? AND origin IS NOT NULL LIMIT 1",
            [required(p, "example")?],
            |r| r.get(0),
        )
        .optional()?;
    Ok(serde_json::from_str(data.as_deref().unwrap_or("null"))?)
}

// A digest identifies the edition seen by the reader, not its mutable title.
// Repeat the check after FFmpeg, inside the write transaction.
pub fn check_source(c: &Connection, p: &Value, path: &str) -> Result<()> {
    let work = required(p, "work")?;
    ensure!(
        c.prepare(
            "SELECT 1 FROM works WHERE id=?1 AND path=?2
        AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||?1)"
        )?
        .exists(params![work, path])?,
        "A obra foi movida ou removida. Reabra o leitor."
    );
    if let Some(digest) = p["fileRevision"].as_str().filter(|s| !s.is_empty()) {
        let signature: Option<String> = c
            .query_row(
                "SELECT signature FROM files WHERE work=? AND digest=?",
                params![work, digest],
                |row| row.get(0),
            )
            .optional()?;
        let expected =
            signature.context("A edição da obra mudou. Reabra o leitor antes de capturar.")?;
        if p["clip"].is_object() {
            ensure!(
                library::signature(Path::new(path)).is_ok_and(|s| s == expected),
                "A mídia mudou ou está desconectada. Confira o arquivo na Biblioteca."
            );
        }
    }
    if p["clip"].is_object()
        && let Some(rev) = p["processingRevision"].as_i64()
    {
        ensure!(
            c.prepare("SELECT 1 FROM jobs WHERE work=? AND revision=?")?
                .exists(params![work, rev])?,
            "A transcrição mudou. Reabra a obra e confira as falas."
        );
    }
    Ok(())
}
