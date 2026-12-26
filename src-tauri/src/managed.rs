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
    // The DB transaction serializes publishers. A completed but unpublished
    // temporary copy from an interrupted process is reusable only by digest.
    let mut tmp = folder.join(format!(".nagi-{}.part", &expected[..expected.len().min(32)]));
    if tmp.try_exists()? {
        ordinary(&tmp)?;
        if tmp.is_file() && fingerprint(&tmp).is_ok_and(|h|h==expected) {
            fs::rename(&tmp,dst)?;
            return Ok(());
        }
        // Never truncate an unverified or unrelated file.
        tmp = folder.join(format!(".{}.part", id()));
    }
    let bytes=src.metadata()?.len();
    let reason=||format!("Falha ao copiar {}. São necessários {} bytes para este arquivo. Confira o espaço disponível em {}.",src.display(),bytes,folder.display());
    let result = (|| -> Result<()> {
        let mut input = fs::File::open(src)?;
        let mut output = fs::File::create_new(&tmp).with_context(reason)?;
        std::io::copy(&mut input, &mut output).with_context(reason)?;
        output.sync_all().with_context(reason)?;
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
// Group episodes/volumes by their title, keeping the counters in the filename.
fn series_name(title: &str) -> &str {
    static PART: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"(?ix)(?:[\s._\-–—]*(?:第\s*\d+\s*[期巻話章]|s\d{1,3}e\d{1,4}|(?:ep(?:isode|isódio)?|vol(?:ume)?|cap(?:ítulo)?|parte|chapter)\.?\s*\d+|[-–—]\s*\d{1,4}))+\s*$").unwrap()
    });
    let base = PART.find(title).map(|m| title[..m.start()].trim()).unwrap_or(title);
    if base.is_empty() { title } else { base }
}

fn ordinary(path: &Path) -> Result<()> {
    let m = path.symlink_metadata()?;
    ensure!(!m.file_type().is_symlink(), "Link não permitido na biblioteca.");
    #[cfg(windows)] {
        use std::os::windows::fs::MetadataExt;
        ensure!(m.file_attributes() & 0x400 == 0, "A pasta da biblioteca contém um redirecionamento.");
    }
    Ok(())
}
fn mkdir(path: &Path) -> Result<()> {
    if !path.try_exists()? { fs::create_dir(path)?; }
    ordinary(path)?;
    ensure!(path.is_dir(), "O destino precisa ser uma pasta.");
    Ok(())
}

pub(crate) fn folder(library: &Path, k: &str, title: &str) -> Result<PathBuf> {
    let category = library.join(match k {
        "Vídeo" => "Animes e vídeos",
        "Mangá" => "Mangás",
        "Novel" => "Novels",
        "Escuta" => "Audiobooks",
        _ => "Outros",
    });
    mkdir(library)?;
    mkdir(&category)?;
    let safe = named(&category, Path::new("obra.tmp"), series_name(title))?;
    let group = stem(&safe);
    let limit = 200usize.saturating_sub(category.as_os_str().to_string_lossy().encode_utf16().count()).min(76);
    ensure!(limit >= 8, "Escolha um caminho mais curto para a biblioteca.");
    let mut size = 0;
    let name: String = group.chars().take_while(|ch| {
        size += ch.len_utf16();
        size <= limit
    }).collect();
    let dir = category.join(name.trim_end_matches([' ', '.']));
    mkdir(&dir)?;
    Ok(dir)
}

// Never replace a different file, even when two editions have the same title.
pub(crate) fn available(dir: &Path, source: &Path, title: &str, hash: &str) -> Result<PathBuf> {
    for n in 1..=10000 {
        let candidate = if n == 1 { title.to_owned() } else { format!("{title} ({n})") };
        let dest = named(dir, source, &candidate)?;
        if !dest.try_exists()? { return Ok(dest); }
        ordinary(&dest)?;
        if dest == source || (dest.is_file() && fingerprint(&dest)? == hash) { return Ok(dest); }
    }
    bail!("Muitos arquivos com o mesmo nome.")
}

fn store(c: &Connection, src: &Path, dest: &Path, hash: &str) -> Result<()> {
    if src == dest || src.to_string_lossy().eq_ignore_ascii_case(&dest.to_string_lossy()) {
        return Ok(());
    }
    // Link only copies we already own. A change to an external source must not change the library.
    if local(c, src)? && !dest.exists() && fs::hard_link(src, dest).is_ok() { return Ok(()); }
    publish(src, dest, hash)
}

fn place(c: &Connection, src: &Path, dir: &Path, title: &str, hash: Option<&str>,
         side_kind: Option<&str>) -> Result<PathBuf> {
    let h = if let Some(digest) = hash { digest.to_owned() } else { fingerprint(src)? };
    let mut dest = available(dir, src, title, &h)?;
    if let Some(side) = side_kind.and_then(|k| companion(src,k)) {
        let digest = fingerprint(&side)?;
        // Disambiguate the media and its sidecar as a pair.
        let mut paired = false;
        for n in 1..=10000 {
            if n > 1 {
                dest = available(dir, src, &format!("{title} ({n})"), &h)?;
            }
            let sub = companion_name(src, &dest, &side)?;
            if sub.try_exists()? {
                ordinary(&sub)?;
                if fingerprint(&sub)? != digest { continue; }
            }
            store(c, &side, &sub, &digest)?;
            paired = true;
            break;
        }
        ensure!(paired, "Não foi possível acomodar o arquivo complementar.");
    }
    store(c,src,&dest,&h)?;
    Ok(dest)
}

pub(super) fn chapter(c: &Connection, src: &Path, title: &str, index: usize) -> Result<PathBuf> {
    let dir = folder(&root(c)?, "Escuta", title)?;
    place(c, src, &dir, &format!("{:02} - {}", index + 1, stem(src)), None, Some("Escuta"))
}
pub(super) fn adopt(c: &Connection, key: &str, path: &Path, hash: &str) -> Result<()> {
    // A scan or an explicit re-open must not convert a reference into a copy.
    if c.prepare("SELECT 1 FROM library_decisions WHERE work=? AND external=1")?.exists([key])? {
        return Ok(());
    }
    let library = root(c)?;
    if path.starts_with(&library) || path.starts_with(library.parent().unwrap().join("prepared")) {
        return Ok(());
    }
    let (title,k): (String,String) = c.query_row("SELECT title,kind FROM works WHERE id=?", [key],
        |r| Ok((r.get(0)?,r.get(1)?)))?;
    let dir = folder(&library, &k, &title)?;
    let side = matches!(k.as_str(),"Mangá"|"Escuta").then_some(k.as_str());
    let stored = place(c, path, &dir, &title, Some(hash), side)?;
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
    if c.prepare("SELECT 1 FROM library_decisions WHERE work=? AND external=1")?.exists([key])? {
        return Ok(path.to_owned());
    }
    let signature = attachment_signature(k, path);
    let library = root(c)?;
    let dest = if path.is_empty() {
        String::new()
    } else if Path::new(path).starts_with(library.parent().unwrap().join("prepared")) {
        // A rendered audiobook is shared with its listening entry, never duplicate it.
        path.to_owned()
    } else {
        let source = Path::new(path);
        let (raw, _, _) = data::work(c,key)?;
        let main = Path::new(&raw);
        let title = stem(main);
        let dir = if main.starts_with(&library) && main.strip_prefix(&library)?.components().count() == 3 {
            let dir = main.parent().unwrap();
            ordinary(dir)?;
            dir.to_owned()
        } else {
            folder(&library, k, &title)?
        };
        let name = side_name(source, &title);
        let pair = study::AUDIO.contains(&ext(source).as_str()).then_some("Escuta");
        place(c,source,&dir,&name,None,pair)?.to_string_lossy().into_owned()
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

fn side_name(source: &Path, title: &str) -> String {
    let base = stem(source);
    if matches!(ext(source).as_str(), "srt"|"ass"|"vtt") {
        if let Some((_,lang)) = base.rsplit_once('.') {
            if jp(lang) { return format!("{title}.{lang}"); }
        }
    }
    title.to_string()
}

fn owned(library: &Path, file: &Path) -> Result<bool> {
    let Ok(relative) = file.strip_prefix(library) else {return Ok(false)};
    let mut dir = library.to_path_buf();
    ordinary(library)?;
    for part in relative.components() {
        let std::path::Component::Normal(name) = part else {bail!("Caminho inválido na biblioteca.")};
        dir.push(name);
        ordinary(&dir)?;
    }
    Ok(file.is_file())
}

fn moved(c: &Connection, key: &str, from: &Path, to: &Path, old: &mut BTreeSet<PathBuf>) -> Result<()> {
    if from.to_string_lossy().eq_ignore_ascii_case(&to.to_string_lossy()) { return Ok(()); }
    c.execute("UPDATE example_source SET file=?1 WHERE file=?2 AND example IN
               (SELECT id FROM examples WHERE work=?3)",
        params![to.to_string_lossy(),from.to_string_lossy(),key])?;
    old.insert(from.to_owned());
    Ok(())
}

fn organize_one(c:&Connection, key:&str, title:&str, old:&mut BTreeSet<PathBuf>) -> Result<bool> {
    let (raw,k,subtitle) = data::work(c,key)?;
    let src = Path::new(&raw);
    let library = root(c)?;
    if !src.is_file() || !owned(&library,src)? { return Ok(false); }
    let dir = folder(&library,&k,title)?;
    let pair = matches!(k.as_str(),"Mangá"|"Escuta").then_some(k.as_str());
    let companion_file = pair.and_then(|kind| companion(src,kind));
    let dst = if named(&dir,src,title)? == src {
        src.to_owned()
    } else {
        place(c,src,&dir,title,None,pair)?
    };
    let changed = src != dst;
    if changed {
        moved(c,key,src,&dst,old)?;
        if let Some(side) = companion_file {
            if owned(&library,&side)? {
                moved(c,key,&side,&companion_name(src,&dst,&side)?,old)?;
            }
        }
        c.execute("UPDATE files SET signature=? WHERE work=?",params![signature(&dst)?,key])?;
    }
    let narration: Option<String> = c.query_row("SELECT path FROM narration WHERE work=?",
        [key],|r| r.get(0)).optional()?;
    let side = narration.as_deref().unwrap_or(&subtitle);
    let attached = Path::new(side);
    let mut relocated = false;
    if !side.is_empty() && attached.is_file() && owned(&library,attached)? {
        let new_name = side_name(attached,&stem(&dst));
        let pair = study::AUDIO.contains(&ext(attached).as_str()).then_some("Escuta");
        let next = if named(&dir,attached,&new_name)? == attached {
            attached.to_owned()
        } else {
            place(c,attached,&dir,&new_name,None,pair)?
        };
        if next != attached {
            relocated = true;
            moved(c,key,attached,&next,old)?;
            if let Some(sub) = pair.and_then(|kind| companion(attached,kind)) {
                if owned(&library,&sub)? {
                    moved(c,key,&sub,&companion_name(attached,&next,&sub)?,old)?;
                }
            }
            let next = next.to_string_lossy();
            c.execute(if narration.is_some() { "UPDATE narration SET path=? WHERE work=?" }
                else { "UPDATE works SET subtitle=? WHERE id=?" },params![next,key])?;
            let mark = attachment_signature(&k,&next);
            c.execute("UPDATE files SET side=? WHERE work=?",params![mark,key])?;
            c.execute("UPDATE media_origins SET attachment=? WHERE work=? AND
                EXISTS(SELECT 1 FROM files WHERE work=? AND pinned=1)",params![mark,key,key])?;
        }
    }
    c.execute("UPDATE works SET title=?,path=? WHERE id=?",params![title,dst.to_string_lossy(),key])?;
    Ok(changed || relocated)
}

// Only after commit, and only for obsolete managed paths. Keep anything shared.
pub(crate) fn release(c:&mut Connection, key:&str) -> Result<Value> {
    let tx=c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let (name,digest):(String,String)=tx.query_row("SELECT w.path,f.digest FROM works w
        JOIN files f ON f.work=w.id JOIN media_origins m ON m.work=w.id
        WHERE w.id=? AND w.path<>'' AND m.source<>'' AND w.path<>m.source COLLATE NOCASE
        AND NOT EXISTS(SELECT 1 FROM library_decisions WHERE work=w.id AND external=1)",
        [key],|r|Ok((r.get(0)?,r.get(1)?))).context("Apenas cópias gerenciadas podem ser removidas.")?;
    let path=PathBuf::from(&name);
    ensure!(owned(&root(&tx)?,&path)? && fingerprint(&path)?==digest,"Arquivo alterado ou externo. A cópia foi preservada.");
    tx.execute("UPDATE works SET path='' WHERE id=?",[key])?;
    tx.execute("UPDATE files SET online=0 WHERE work=?",[key])?;
    tx.commit()?;
    cleanup(c,BTreeSet::from([path.clone()]));
    if path.try_exists()? {
        let tx=c.transaction()?;
        tx.execute("UPDATE works SET path=? WHERE id=? AND path=''",params![name,key])?;
        tx.execute("UPDATE files SET online=1 WHERE work=?",[key])?;
        tx.commit()?;
        bail!("Esta cópia está em uso ou é compartilhada. O arquivo foi mantido.");
    }
    Ok(json!(true))
}

pub(crate) fn cleanup(c: &Connection, old: BTreeSet<PathBuf>) {
    let Ok(library) = root(c) else { return };
    for path in old {
        if !owned(&library,&path).unwrap_or(false) { continue; }
        let used = c.query_row("SELECT EXISTS(
            SELECT 1 FROM works WHERE path=?1 OR subtitle=?1 OR cover=?1
            UNION ALL SELECT 1 FROM narration WHERE path=?1
            UNION ALL SELECT 1 FROM media_origins WHERE source=?1
            UNION ALL SELECT 1 FROM example_source WHERE file=?1
            UNION ALL SELECT 1 FROM chapter_archive WHERE instr(items,json_quote(?1))>0
            UNION ALL SELECT 1 FROM chapter_sets WHERE instr(chapters,json_quote(?1))>0
            UNION ALL SELECT 1 FROM anki_media WHERE path=?1
            UNION ALL SELECT 1 FROM examples WHERE voice=?1 OR image=?1
            UNION ALL SELECT 1 FROM cards WHERE word_audio=?1
            UNION ALL SELECT 1 FROM identifications WHERE cover=?1
            UNION ALL SELECT 1 FROM works WHERE instr(?1,substr(path,1,length(path)-length(?2)))=1
                AND path<>'' AND kind IN ('Mangá','Escuta') AND ?3=1)",
            params![path.to_string_lossy(),ext(&path),matches!(ext(&path).as_str(),"mokuro"|"srt"|"ass"|"vtt")],
            |r| r.get::<_,bool>(0)).unwrap_or(true);
        if !used && fs::remove_file(&path).is_ok() {
            if let Some(parent) = path.parent().filter(|p| *p != library) {
                let _ = fs::remove_dir(parent); // empty folders only
            }
        }
    }
}

pub fn finish_title(tx: rusqlite::Transaction<'_>, work: &str, title: &str) -> Result<()> {
    finish_titles(tx, &[(work,title)])
}
pub fn finish_titles(tx: rusqlite::Transaction<'_>, titles:&[(&str,&str)]) -> Result<()> {
    let mut old = BTreeSet::new();
    for &(work,title) in titles {
        if !title.trim().is_empty() && tx.prepare("SELECT 1 FROM media_origins WHERE work=?")?.exists([work])? {
            organize_one(&tx,work,title,&mut old)?;
        }
    }
    let db = tx.path().map(PathBuf::from);
    tx.commit()?;
    if !old.is_empty() {
        if let Some(conn) = db.and_then(|p|Connection::open_with_flags(p,rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).ok()) {
            cleanup(&conn,old);
        }
    }
    Ok(())
}

pub fn organize(c:&mut Connection) -> Result<usize> {
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let list = rows(&tx,"SELECT id,title FROM works WHERE path<>'' AND title<>''",[])?;
    let mut old = BTreeSet::new();
    let mut count = 0;
    for item in list.as_array().into_iter().flatten() {
        if organize_one(&tx,required(item,"id")?,required(item,"title")?,&mut old)? {count+=1;}
    }
    let library = root(&tx)?;
    for (table,col) in [("chapter_sets","chapters"),("chapter_archive","items")] {
        let all = rows(&tx,&format!("SELECT book,title,{col} items FROM {table} JOIN works ON id=book"),[])?;
        for item in all.as_array().into_iter().flatten() {
            let mut chapters:Vec<Value> = serde_json::from_str(required(item,"items")?)?;
            let mut changed = false;
            for (i,ch) in chapters.iter_mut().enumerate() {
                let src = PathBuf::from(text(ch,"local"));
                if !src.is_file() || !owned(&library,&src)? { continue; }
                let original = Path::new(text(ch,"path"));
                let title = required(item,"title")?;
                let dir = folder(&library,"Escuta",title)?;
                let label = format!("{:02} - {}",i+1,stem(original));
                if named(&dir,&src,&label)? == src { continue; }
                let dest = place(&tx,&src,&dir,&label,None,Some("Escuta"))?;
                if dest != src {
                    moved(&tx,required(item,"book")?,&src,&dest,&mut old)?;
                    ch["local"] = json!(dest);
                    changed = true;
                }
            }
            if changed {
                count+=1;
                tx.execute(&format!("UPDATE {table} SET {col}=? WHERE book=?"),
                    params![serde_json::to_string(&chapters)?,required(item,"book")?])?;
            }
        }
    }
    tx.commit()?;
    cleanup(c,old);
    Ok(count)
}
