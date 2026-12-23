//! Only attachments referenced by cards are shared. A peer can supply a hash
//! and extension, never a local path or a destination filename.
use super::*;
#[derive(Serialize, Deserialize)]
pub(super) struct Asset {
    id: String,
    slot: String,
    key: String,
    synth: i64,
}
fn allowed(slot: &str, ext: &str) -> bool {
    match slot {
        "image" => matches!(ext, "jpg" | "jpeg" | "png" | "webp" | "gif" | "avif"),
        "word" | "voice" => matches!(
            ext,
            "wav" | "mp3" | "m4a" | "webm" | "ogg" | "oga" | "m4b" | "opus" | "aac" | "flac"
        ),
        _ => false,
    }
}
fn digest(file: &Path) -> Result<String> {
    let mut hasher = Sha256::new();
    let size = std::io::copy(&mut fs::File::open(file)?.take(LIMIT + 1), &mut hasher)?;
    ensure!(
        size > 0 && size <= LIMIT,
        "Anexo inválido ou maior que 256 MiB."
    );
    Ok(format!("{:x}", hasher.finalize()))
}
pub(super) fn send(
    root: &Path,
    base: &Path,
    db: &Connection,
    cfg: &Config,
    stats: &mut Stats,
) -> Result<Vec<Asset>> {
    let assets = folder(base, "assets")?;
    let mut out = vec![];
    let mut q=db.prepare("SELECT id,'word',word_audio,word_synth FROM cards WHERE ?1 AND word_audio<>'' AND id NOT IN(SELECT card FROM card_trash)
      UNION ALL SELECT id,'voice',voice,synth FROM examples WHERE ?2 AND voice<>'' AND card NOT IN(SELECT card FROM card_trash)
      UNION ALL SELECT id,'image',image,0 FROM examples WHERE ?2 AND image<>'' AND card NOT IN(SELECT card FROM card_trash) ORDER BY 1,2")?;
    let mut cursor = q.query(params![cfg.pronunciation, cfg.media])?;
    while let Some(row) = cursor.next()? {
        let slot: String = row.get(1)?;
        let file = PathBuf::from(row.get::<_, String>(2)?);
        let ext = file
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !allowed(&slot, &ext) || card_media::relative(root, &file).is_err() {
            stats.missing += 1;
            continue;
        }
        let hash = digest(&file)?;
        let key = format!("{hash}.{ext}");
        let dest = child(&assets, &key)?;
        if !dest.try_exists()? {
            atomic(&dest, |f| {
                let mut source = fs::File::open(&file)?;
                let n = std::io::copy(&mut source, f)?;
                ensure!(
                    n <= LIMIT && digest(&file)? == hash,
                    "O anexo mudou durante a cópia."
                );
                Ok(())
            })?;
            stats.uploaded += 1;
        }
        out.push(Asset {
            id: row.get(0)?,
            slot,
            key,
            synth: row.get(3)?,
        });
    }
    Ok(out)
}
pub(super) fn receive(
    root: &Path,
    base: &Path,
    db: &mut Connection,
    cfg: &Config,
    list: &[Asset],
    stats: &mut Stats,
) -> Result<()> {
    if list.is_empty() {
        return Ok(());
    }
    let assets = folder(base, "assets")?;
    let stage = capture::Stage::new(root)?;
    let scratch = stage.root().join("media");
    fs::create_dir(&scratch)?;
    let mut ready = vec![];
    let mut incomplete = BTreeSet::new();
    for a in list {
        let (sql, update) = match a.slot.as_str() {
            "word" if cfg.pronunciation => (
                "SELECT id FROM cards WHERE id=? AND word_audio='' AND id NOT IN(SELECT card FROM card_trash)",
                "UPDATE cards SET word_audio=?1,word_synth=?2 WHERE id=?3 AND word_audio=''",
            ),
            "image" if cfg.media => (
                "SELECT card FROM examples WHERE id=? AND image='' AND card NOT IN(SELECT card FROM card_trash)",
                "UPDATE examples SET image=?1 WHERE id=?3 AND image=''",
            ),
            "voice" if cfg.media => (
                "SELECT card FROM examples WHERE id=? AND voice='' AND card NOT IN(SELECT card FROM card_trash)",
                "UPDATE examples SET voice=?1,synth=?2 WHERE id=?3 AND voice=''",
            ),
            _ => continue,
        };
        let Some(card) = db
            .prepare_cached(sql)?
            .query_row([&a.id], |r| r.get::<_, String>(0))
            .optional()?
        else {
            continue;
        };
        let (expected, ext) = a
            .key
            .split_once('.')
            .context("Referência de anexo inválida.")?;
        ensure!(
            expected.len() == 64
                && expected.bytes().all(|c| c.is_ascii_hexdigit())
                && allowed(&a.slot, ext),
            "Anexo incompatível."
        );
        let src = child(&assets, &a.key)?;
        if !src.is_file() {
            stats.missing += 1;
            continue;
        }
        if incomplete.contains(&a.key) {
            continue;
        }
        let local = scratch.join(&a.key);
        if !local.exists() {
            let mut dest = fs::File::create_new(&local)?;
            let n = std::io::copy(&mut fs::File::open(src)?.take(LIMIT + 1), &mut dest)?;
            drop(dest);
            if n == 0 || n > LIMIT || digest(&local)? != expected {
                incomplete.insert(a.key.clone());
                stats.missing += 1;
                stats.warnings.insert(
                    "Anexo incompleto. Aguarde o provedor de nuvem e tente outra vez.".to_owned(),
                );
                continue;
            }
        }
        ready.push((card, update, local, a));
    }
    if !ready.is_empty() {
        let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let mut ids = BTreeSet::new();
        for (card, sql, path, a) in ready {
            ids.insert(card);
            stats.downloaded += tx.prepare_cached(sql)?.execute(params![
                path.to_string_lossy(),
                a.synth == 1,
                a.id
            ])?;
        }
        card_media::finish(tx, Some(&ids.into_iter().collect::<Vec<_>>()))?;
    }
    Ok(())
}
