//! Originals are still discoverable by the watcher. Readers and jobs use immutable copies.
use super::*;
fn root(c: &Connection) -> Result<PathBuf> {
    let dir = Path::new(c.path().context("Perfil sem arquivo")?)
        .parent()
        .context("Perfil não encontrado")?;
    Ok(dir.join("Biblioteca"))
}

pub(super) fn local(c: &Connection, path: &Path) -> Result<bool> {
    Ok(path.starts_with(root(c)?))
}
fn publish(src: &Path, dst: &Path, expected: &str) -> Result<()> {
    if dst.is_file() {
        ensure!(
            fingerprint(dst)? == expected,
            "A cópia local está danificada. Confira {}",
            dst.display()
        );
        return Ok(());
    }
    let folder = dst.parent().context("Destino inválido")?;
    fs::create_dir_all(folder)?;
    let tmp = folder.join(format!(".{}.part", id()));
    let result = (|| -> Result<()> {
        let mut input = fs::File::open(src)?;
        let mut output = fs::File::create_new(&tmp)?;
        std::io::copy(&mut input, &mut output)
            .context("Falha ao copiar para a biblioteca. Confira o espaço disponível.")?;
        output.sync_all()?;
        drop(output);
        ensure!(
            fingerprint(&tmp)? == expected,
            "O arquivo mudou durante a cópia. Tente novamente."
        );
        if let Err(e) = fs::rename(&tmp, dst) {
            if !dst.is_file() || fingerprint(dst)? != expected {
                return Err(e.into());
            }
        }
        Ok(())
    })();
    let _ = fs::remove_file(&tmp);
    result
}
pub fn copy(c: &Connection, path: &Path, hash: Option<&str>) -> Result<PathBuf> {
    copy_as(c, path, hash, None)
}
fn copy_as(
    c: &Connection,
    path: &Path,
    hash: Option<&str>,
    title: Option<&str>,
) -> Result<PathBuf> {
    let library = root(c)?;
    if path.starts_with(&library) || path.starts_with(library.parent().unwrap().join("prepared")) {
        return Ok(path.to_path_buf());
    }
    let digest = match hash {
        Some(s) => s.to_owned(),
        None => fingerprint(path)?,
    };
    // Preserve companion subtitles and Mokuro files beside the archived media.
    let side = if study::AUDIO.contains(&ext(path).as_str()) {
        companion(path, "Escuta")
    } else if kind(path) == Some("Mangá") {
        companion(path, "Mangá")
    } else {
        None
    };
    let companion = side.map(|s| fingerprint(&s).map(|h| (s, h))).transpose()?;
    let mut identity = Sha256::new();
    identity.update(&digest);
    if let Some((_, h)) = &companion {
        identity.update(h);
    }
    let dir = library.join(format!("{:x}", identity.finalize())[..24].to_string());
    let dest = match title {
        Some(t) => named(&dir, path, t)?,
        None => dir.join(path.file_name().context("Nome inválido")?),
    };
    if let Some((s, h)) = companion {
        publish(&s, &companion_name(path, &dest, &s)?, &h)?
    }
    publish(path, &dest, &digest)?;
    Ok(dest)
}
pub(super) fn adopt(c: &Connection, key: &str, path: &Path, hash: &str) -> Result<()> {
    let title: String = c.query_row("SELECT title FROM works WHERE id=?", [key], |r| r.get(0))?;
    let stored = copy_as(c, path, Some(hash), Some(&title))?;
    if stored != path {
        c.execute("INSERT INTO media_origins(work,source,source_signature) VALUES(?,?,?) ON CONFLICT(work) DO UPDATE SET source=excluded.source,source_signature=excluded.source_signature",params![key,path.to_string_lossy(),signature(path)?])?;
        c.execute(
            "UPDATE works SET path=? WHERE id=?",
            params![stored.to_string_lossy(), key],
        )?;
        c.execute(
            "UPDATE files SET signature=?,online=1 WHERE work=?",
            params![signature(&stored)?, key],
        )?;
    }
    Ok(())
}
pub(super) fn side(c: &Connection, key: &str, k: &str, path: &str, pinned: bool) -> Result<String> {
    let signature = attachment_signature(k, path);
    let dest = if path.is_empty() {
        String::new()
    } else {
        copy(c, Path::new(path), None)?
            .to_string_lossy()
            .into_owned()
    };
    let marker = if pinned {
        attachment_signature(k, &dest)
    } else {
        signature
    };
    c.execute(
        "UPDATE media_origins SET attachment=? WHERE work=?",
        params![marker, key],
    )?;
    Ok(dest)
}

// Form a single Windows-safe component. The extension is always taken from the source.
pub(crate) fn named(dir: &Path, original: &Path, title: &str) -> Result<PathBuf> {
    let ext = original
        .extension()
        .and_then(|x| x.to_str())
        .context("Extensão ausente")?;
    let clean: String = title
        .trim()
        .chars()
        .map(|ch| match ch {
            '/' => '／',
            '\\' => '＼',
            ':' => '：',
            '*' => '＊',
            '?' => '？',
            '"' => '＂',
            '<' => '＜',
            '>' => '＞',
            '|' => '｜',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    let mut name = clean.trim_matches(['.', ' ']).to_string();
    ensure!(!name.is_empty(), "Título inválido");
    let token = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    if matches!(token.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (token.len() == 4
            && token.ends_with(|c: char| c.is_ascii_digit())
            && (token.starts_with("COM") || token.starts_with("LPT")))
    {
        name.insert(0, '_');
    }
    let limit = 245usize
        .saturating_sub(dir.as_os_str().to_string_lossy().encode_utf16().count() + ext.len() + 2)
        .min(210);
    ensure!(limit >= 28, "Caminho da biblioteca longo demais");
    if name.encode_utf16().count() > limit {
        let end = name
            .chars()
            .rev()
            .take(16)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<String>();
        let mut n = end.encode_utf16().count() + 1;
        name = name
            .chars()
            .take_while(|c| {
                n += c.len_utf16();
                n <= limit
            })
            .collect();
        name.push('…');
        name.push_str(&end);
    }
    Ok(dir.join(format!("{name}.{ext}")))
}

fn companion_name(src: &Path, dst: &Path, side: &Path) -> Result<PathBuf> {
    let name = side
        .file_name()
        .and_then(|v| v.to_str())
        .context("Anexo inválido")?;
    let suffix = name
        .get(stem(src).len()..)
        .filter(|s| s.starts_with('.'))
        .context("Anexo sem extensão")?;
    Ok(dst.with_file_name(format!("{}{suffix}", stem(dst))))
}

// Identification may finish after the import. Keep the previous files available until
// the new paths and references have committed. Originals are never renamed.
pub fn finish_title(tx: rusqlite::Transaction<'_>, work: &str, title: &str) -> Result<()> {
    if title.trim().is_empty() {
        tx.commit()?;
        return Ok(());
    }
    let (raw, k, _) = data::work(&tx, work)?;
    let src = Path::new(&raw);
    if !local(&tx, src)?
        || !tx
            .prepare("SELECT 1 FROM media_origins WHERE work=?")?
            .exists([work])?
    {
        tx.commit()?;
        return Ok(());
    }
    let folder = src.parent().context("Pasta ausente")?;
    ensure!(
        folder.parent() == Some(root(&tx)?.as_path())
            && !folder.symlink_metadata()?.file_type().is_symlink(),
        "Pasta da biblioteca inválida"
    );
    let dst = named(folder, src, title)?;
    let mut old = Vec::new();
    if src != dst {
        let mut pairs = vec![(src.to_path_buf(), dst.clone())];
        if matches!(k.as_str(), "Mangá" | "Escuta") {
            if let Some(side) = companion(src, &k) {
                pairs.push((side.clone(), companion_name(src, &dst, &side)?))
            }
        }
        let shared = tx
            .prepare(
                "SELECT 1 FROM works WHERE id<>?1 AND (path=?2 OR subtitle=?2)
            UNION ALL SELECT 1 FROM narration WHERE path=?2
            UNION ALL SELECT 1 FROM chapter_archive WHERE instr(items,json_quote(?2))>0
            UNION ALL SELECT 1 FROM chapter_sets WHERE instr(chapters,json_quote(?2))>0",
            )?
            .exists(params![work, raw])?;
        for (from, to) in pairs {
            if from
                .to_string_lossy()
                .eq_ignore_ascii_case(&to.to_string_lossy())
            {
                continue;
            }
            ensure!(from.symlink_metadata()?.is_file(), "Arquivo inválido");
            if fs::hard_link(&from, &to).is_err() {
                publish(&from, &to, &fingerprint(&from)?)?;
            }
            if !shared {
                old.push(from)
            }
        }
        tx.execute("UPDATE example_source SET file=?1 WHERE file=?2 AND example IN (SELECT id FROM examples WHERE card IS NOT NULL AND work=?3)",params![dst.to_string_lossy(),raw,work])?;
        tx.execute(
            "UPDATE files SET signature=? WHERE work=?",
            params![signature(&dst)?, work],
        )?;
    }
    tx.execute(
        "UPDATE works SET title=?, path=? WHERE id=?",
        params![title, dst.to_string_lossy(), work],
    )?;
    tx.commit()?;
    for file in old {
        let _ = fs::remove_file(file);
    }
    Ok(())
}
