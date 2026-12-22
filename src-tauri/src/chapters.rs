//! The saved manifest drives preparation, seeking and sentence alignment.
use super::*;
#[cfg(test)]
#[path = "chapter_tests.rs"]
mod tests;
use std::{collections::HashSet, process::Stdio};

fn digits(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .map(|x| match x {
            '０'..='９' => char::from_u32(x as u32 - '０' as u32 + 48).unwrap(),
            _ => x,
        })
        .collect()
}
fn chapter_number(name: &str) -> Option<u32> {
    let s = name.trim_start_matches(|c: char| c.is_whitespace() || "【[（(_-.".contains(c));
    if [
        "序章",
        "プロローグ",
        "はじめに",
        "まえがき",
        "prologue",
        "intro",
    ]
    .iter()
    .any(|p| s.starts_with(p))
    {
        return Some(0);
    }
    if ["終章", "エピローグ", "あとがき", "epilogue", "outro"]
        .iter()
        .any(|p| s.starts_with(p))
    {
        return Some(u32::MAX);
    }
    let mut n = s;
    for p in [
        "chapter",
        "capítulo",
        "capitulo",
        "track",
        "parte",
        "part",
        "ch",
        "第",
    ] {
        if let Some(t) = s.strip_prefix(p) {
            n = t.trim_start_matches(|c: char| c.is_whitespace() || "_-.".contains(c));
            break;
        }
    }
    if n.starts_with(|c: char| c.is_ascii_digit()) {
        return n
            .chars()
            .take_while(char::is_ascii_digit)
            .collect::<String>()
            .parse()
            .ok();
    }
    let (mut sum, mut v, mut seen) = (0u32, 0u32, false);
    for ch in n.chars() {
        if let Some(d) = "〇一二三四五六七八九".chars().position(|k| k == ch) {
            v = v.checked_mul(10)?.checked_add(d as u32)?;
        } else if ch == '十' || ch == '百' {
            sum = sum.checked_add(v.max(1).checked_mul(if ch == '十' { 10 } else { 100 })?)?;
            v = 0
        } else if seen && "章話部回巻".contains(ch) {
            return sum.checked_add(v);
        } else {
            return None;
        }
        seen = true;
    }
    None
}
fn natural(s: &str) -> String {
    let mut name = String::new();
    let mut num = String::new();
    for c in digits(s).chars().chain(std::iter::once('\0')) {
        if c.is_ascii_digit() {
            num.push(c);
            continue;
        }
        if !num.is_empty() {
            let n = num.trim_start_matches('0');
            name.push_str(&format!("{:06}{}", n.len(), n));
            num.clear();
        }
        name.push(c)
    }
    name
}
fn is_disc(s: &str) -> bool {
    ["disc", "disk", "cd", "ディスク"].iter().any(|p| {
        s.strip_prefix(p)
            .is_some_and(|v| v.trim_matches([' ', '-', '_']).parse::<u32>().is_ok())
    })
}
fn audio(p: &Path) -> bool {
    study::AUDIO.contains(&ext(p).as_str())
}
fn read_audio(dir: &Path, include_discs: bool) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for e in fs::read_dir(dir).into_iter().flatten().flatten() {
        if let Ok(t) = e.file_type() {
            if t.is_file() && audio(&e.path()) {
                files.push(e.path())
            } else if include_discs
                && t.is_dir()
                && is_disc(&digits(&e.file_name().to_string_lossy()))
            {
                files.extend(read_audio(&e.path(), false))
            }
        }
    }
    files.sort();
    files
}
fn candidates(book: &Path, only: bool) -> Vec<PathBuf> {
    let Some(dir) = book.parent() else {
        return vec![];
    };
    let base = digits(&stem(book));
    let mut dedicated = vec![dir.join(stem(book))];
    if only {
        for n in [
            "Audio",
            "Áudio",
            "Audiobook",
            "Audiobooks",
            "朗読",
            "音声",
            "オーディオブック",
        ] {
            dedicated.push(dir.join(n))
        }
    }
    for folder in dedicated {
        let files = read_audio(&folder, true);
        if files.len() > 1 {
            return files;
        }
    }
    let mut same = vec![];
    let mut numbered = vec![];
    for file in read_audio(dir, only) {
        let name = digits(&stem(&file));
        if name == base {
            return vec![];
        }
        if let Some(tail) = name.strip_prefix(&base) {
            if chapter_number(tail).is_some() {
                same.push(file);
                continue;
            }
        }
        if only && (chapter_number(&name).is_some() || file.parent() != Some(dir)) {
            numbered.push(file)
        }
    }
    if same.len() > 1 {
        same
    } else if numbered.len() > 1 {
        numbered
    } else {
        vec![]
    }
}
pub struct Plan {
    book: PathBuf,
    files: Vec<PathBuf>,
    manual: bool,
    warning: String,
}
pub fn discover(c: &Connection, paths: &mut BTreeSet<PathBuf>) -> Result<Vec<Plan>> {
    let mut plans = Vec::new();
    let mut skip = HashSet::new();
    for book in paths
        .iter()
        .filter(|p| kind(p) == Some("Novel") && p.is_file())
    {
        let Some(folder) = book.parent() else {
            continue;
        };
        let saved = rows(
            c,
            "SELECT f.pinned,g.inputs,g.manual,g.listening FROM works w JOIN files f ON w.id=f.work LEFT JOIN chapter_sets g ON g.book=w.id LEFT JOIN media_origins m ON m.work=w.id WHERE coalesce(m.source,w.path)=? COLLATE NOCASE",
            [book.to_string_lossy()],
        )?;
        let old = &saved[0];
        if old["pinned"] == 1 && old["inputs"].is_null() {
            continue;
        }
        let prior: Vec<PathBuf> = serde_json::from_str(text(old, "inputs")).unwrap_or_default();
        let manual = old["manual"] == 1;
        let mut files = if manual {
            prior.clone()
        } else {
            let only = fs::read_dir(folder)?
                .flatten()
                .filter(|e| kind(&e.path()) == Some("Novel"))
                .take(2)
                .count()
                == 1;
            candidates(book, only)
        };
        let mut warning = String::new();
        if let Some(missing) = prior.iter().find(|f| !f.is_file()) {
            warning = format!(
                "Capítulo ausente · {}. Ordem anterior preservada.",
                stem(missing)
            );
            files = prior.clone()
        } else if files.is_empty() && !prior.is_empty() {
            files = prior
        }
        if files.len() < 2 {
            continue;
        }
        skip.extend(files.iter().cloned());
        plans.push(Plan {
            book: book.clone(),
            files,
            manual,
            warning,
        })
    }
    for f in skip {
        if existing(c, &f.to_string_lossy())?.is_none() {
            paths.remove(&f);
        }
    }
    Ok(plans)
}
fn plan_key(files: &[PathBuf], manual: bool) -> Result<String> {
    let mut h = Sha256::new();
    let mut dirs = std::collections::HashMap::new();
    h.update([manual as u8]);
    for f in files {
        h.update(f.to_string_lossy().as_bytes());
        h.update(signature(f)?);
        let dir = f.parent().context("Pasta do capítulo ausente")?;
        let files = dirs.entry(dir).or_insert_with(|| {
            sidecars(dir)
                .into_iter()
                .filter(|p| !audio(p))
                .collect::<Vec<_>>()
        });
        if let Some(side) = best_side(f, "Escuta", files) {
            h.update(side_signature(&side.to_string_lossy()))
        }
    }
    Ok(format!("{h:x}", h = h.finalize()))
}
fn archive(c: &Connection, files: &[PathBuf], manual: bool, title: &str) -> Result<Vec<Value>> {
    let mut items = ordered(files, manual)?;
    for (i, entry) in items.iter_mut().enumerate() {
        let src = Path::new(required(entry, "path")?);
        let owned = managed::chapter(c, src, title, i)?;
        entry["local"] = json!(owned);
    }
    Ok(items)
}
fn local(entry: &Value) -> Result<&str> {
    if entry["local"].is_string() {
        required(entry, "local")
    } else {
        required(entry, "path")
    }
}
fn set_plan(c: &Connection, key: &str, files: &[PathBuf], manual: bool, hash: &str) -> Result<()> {
    c.execute("INSERT INTO chapter_sets(book,inputs,manual,planned) VALUES(?,?,?,?) ON CONFLICT(book) DO UPDATE SET inputs=excluded.inputs,manual=excluded.manual,planned=excluded.planned,warning=''",params![key,serde_json::to_string(files)?,manual,hash])?;
    let title: String = c.query_row("SELECT title FROM works WHERE id=?", [key], |r| r.get(0))?;
    let items = archive(c, files, manual, &title)?;
    ensure!(
        plan_key(files, manual)? == hash,
        "Arquivos alterados durante a cópia"
    );
    c.execute(
        "INSERT OR REPLACE INTO chapter_archive VALUES(?,?,?)",
        params![key, hash, serde_json::to_string(&items)?],
    )?;
    c.execute("DELETE FROM chapter_pending WHERE book=?", [key])?;
    refresh(c, key)
}
pub fn observe(c: &mut Connection, plans: Vec<Plan>, now: i64) -> Result<bool> {
    let mut changed = false;
    let active: HashSet<_> = plans.iter().map(|p| p.book.clone()).collect();
    for row in rows(
        c,
        "SELECT p.book,coalesce(m.source,w.path) path FROM chapter_pending p JOIN works w ON w.id=p.book LEFT JOIN media_origins m ON m.work=w.id",
        [],
    )?
    .as_array()
    .unwrap()
    {
        if !active.contains(Path::new(text(row, "path"))) {
            c.execute(
                "DELETE FROM chapter_pending WHERE book=?",
                [text(row, "book")],
            )?;
        }
    }
    for p in plans {
        let Some(key) = existing(c, &p.book.to_string_lossy())? else {
            continue;
        };
        if !p.warning.is_empty() {
            c.execute("DELETE FROM chapter_pending WHERE book=?", [&key])?;
            changed |= c.execute(
                "UPDATE chapter_sets SET warning=?1 WHERE book=?2 AND warning<>?1",
                params![p.warning, key],
            )? > 0;
            continue;
        }
        let Ok(hash) = plan_key(&p.files, p.manual) else {
            continue;
        };
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let old = rows(
            &tx,
            "SELECT g.planned,g.manual,g.warning,g.applied,w.path,f.pinned FROM files f LEFT JOIN chapter_sets g ON f.work=g.book LEFT JOIN works w ON w.id=g.listening WHERE f.work=?",
            [&key],
        )?;
        let prev = &old[0];
        if (prev["manual"] == 1) != p.manual || (prev["pinned"] == 1 && prev["planned"].is_null()) {
            continue;
        }
        let intact = hash == text(prev, "planned")
            && (hash != text(prev, "applied") || Path::new(text(prev, "path")).is_file());
        if intact {
            if text(prev, "warning").starts_with("Capítulo ausente") {
                tx.execute("UPDATE chapter_sets SET warning='' WHERE book=?", [&key])?;
                if hash != text(prev, "applied") {
                    refresh(&tx, &key)?;
                }
                changed = true
            }
            tx.execute("DELETE FROM chapter_pending WHERE book=?", [&key])?;
        } else {
            let observed = rows(&tx, "SELECT * FROM chapter_pending WHERE book=?", [&key])?;
            if text(&observed[0], "digest") != hash {
                tx.execute(
                    "INSERT OR REPLACE INTO chapter_pending VALUES(?,?,?)",
                    params![key, hash, now],
                )?;
            } else if now - observed[0]["since"].as_i64().unwrap_or(now) >= 2500 {
                set_plan(&tx, &key, &p.files, p.manual, &hash)?;
                changed = true;
            }
        }
        tx.commit()?;
    }
    Ok(changed)
}
fn tag<'a>(v: &'a Value, name: &str) -> &'a str {
    v.as_object()
        .and_then(|o| o.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)))
        .and_then(|(_, s)| s.as_str())
        .unwrap_or("")
        .trim()
}
pub fn tags(f: &Path) -> Value {
    let mut format = media::cmd("ffprobe")
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration:format_tags=title,album,artist,album_artist,date,track,disc",
            "-of",
            "json",
        ])
        .arg(f)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| serde_json::from_slice::<Value>(&o.stdout).ok())
        .map(|d| d["format"].clone())
        .unwrap_or_default();
    if format.is_null() {
        return json!({});
    }
    let t = &format["tags"];
    let mut v = json!({});
    for key in [
        "title",
        "album",
        "artist",
        "album_artist",
        "date",
        "track",
        "disc",
    ] {
        if !tag(t, key).is_empty() {
            v[key] = json!(tag(t, key))
        }
    }
    v["duration"] = format["duration"].take();
    v
}
fn tag_num(t: &Value, key: &str) -> Option<u32> {
    tag(t, key)
        .split('/')
        .next()?
        .trim()
        .parse()
        .ok()
        .filter(|n| *n > 0)
}
fn ordered(paths: &[PathBuf], manual: bool) -> Result<Vec<Value>> {
    let mut rows = vec![];
    let mut numbers = HashSet::new();
    let mut complete = true;
    for path in paths {
        let t = tags(path);
        let file = stem(path);
        let parent = digits(
            &path
                .parent()
                .unwrap_or(path)
                .file_name()
                .unwrap_or_default()
                .to_string_lossy(),
        );
        let disc = tag_num(&t, "disc")
            .or_else(|| {
                is_disc(&parent)
                    .then(|| {
                        parent
                            .chars()
                            .filter(char::is_ascii_digit)
                            .collect::<String>()
                            .parse()
                            .ok()
                    })
                    .flatten()
            })
            .unwrap_or(1);
        let track = tag_num(&t, "track");
        if track.is_none() || !numbers.insert((disc, track)) {
            complete = false
        }
        let title = if tag(&t, "title").is_empty() {
            &file
        } else {
            tag(&t, "title")
        };
        let duration = tag(&t, "duration").parse::<f64>().unwrap_or_default();
        ensure!(
            duration > 0. && duration.is_finite(),
            "Áudio inválido ou incompleto · {file}"
        );
        let name = digits(&file);
        let num = chapter_number(&name)
            .or_else(|| name.split_once('第').and_then(|(_, s)| chapter_number(s)));
        rows.push((disc,track,num,natural(&name),json!({"path":path,"file":file,"title":title,"duration":duration,"disc":disc,"track":track,"signature":signature(path)?})));
    }
    let numbered = rows.iter().all(|x| x.2.is_some());
    if !manual {
        rows.sort_by(|a, b| {
            a.0.cmp(&b.0)
                .then_with(|| {
                    if complete {
                        a.1.cmp(&b.1)
                    } else if numbered {
                        a.2.cmp(&b.2)
                    } else {
                        std::cmp::Ordering::Equal
                    }
                })
                .then_with(|| a.3.cmp(&b.3))
        })
    }
    Ok(rows
        .into_iter()
        .map(|mut r| {
            r.4["order"] = json!(if manual {
                "Manual"
            } else if complete {
                "Disco e faixa"
            } else if numbered {
                "Capítulo"
            } else {
                "Nome do arquivo"
            });
            r.4
        })
        .collect())
}
fn paths(p: &Value) -> Result<Vec<PathBuf>> {
    let list = p["paths"].as_array().context("Escolha os capítulos")?;
    ensure!(
        (2..=2000).contains(&list.len()),
        "Selecione entre 2 e 2000 arquivos de áudio."
    );
    let mut seen = HashSet::new();
    list.iter()
        .map(|x| {
            let file = media::verify_file(x.as_str().unwrap_or(""), study::AUDIO)?;
            ensure!(seen.insert(file.canonicalize()?), "Capítulo repetido");
            Ok(file)
        })
        .collect()
}
pub fn preview(p: &Value) -> Result<Value> {
    Ok(json!(ordered(&paths(p)?, false)?))
}
pub fn select(c: &mut Connection, p: &Value) -> Result<Value> {
    let key = required(p, "work")?;
    let files = paths(p)?;
    let digest = plan_key(&files, true)?;
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    ensure!(data::work(&tx, key)?.1 == "Novel", "Abra o livro primeiro.");
    ensure!(
        can_sync(&tx, key)? || p["replace"] == true,
        "Confira os tempos manuais antes de trocar a narração."
    );
    set_plan(&tx, key, &files, true, &digest)?;
    tx.execute("UPDATE chapter_sets SET replace_sync=(SELECT value FROM annotations WHERE work=?1 AND field='sync') WHERE book=?1",[key])?;
    tx.commit()?;
    Ok(json!(true))
}
pub fn list(c: &Connection, key: &str) -> Result<Value> {
    let result = rows(
        c,
        "SELECT g.chapters FROM chapter_sets g WHERE g.book=?1 OR g.listening=?1",
        [key],
    )?;
    Ok(serde_json::from_str(text(&result[0], "chapters")).unwrap_or_else(|_| json!([])))
}
pub fn linked(c: &Connection, key: &str) -> Result<Value> {
    let result = rows(
        c,
        "SELECT a.value FROM chapter_sets g JOIN annotations a ON a.work=g.book AND a.field='sync' WHERE g.listening=? AND NOT EXISTS(SELECT 1 FROM annotations m WHERE m.work=g.book AND m.field='syncMeta' AND json_array_length(m.value,'$.check')>0)",
        [key],
    )?;
    let cues: Vec<Value> = serde_json::from_str(text(&result[0], "value")).unwrap_or_default();
    Ok(json!(
        cues.into_iter()
            .filter(|item| item["skip"] != true)
            .collect::<Vec<_>>()
    ))
}
pub fn subtitles(c: &Connection, key: &str) -> Result<Value> {
    let mut parts = vec![];
    let chapters = list(c, key)?;
    let mut dirs = std::collections::HashMap::new();
    for f in chapters.as_array().into_iter().flatten() {
        let source = Path::new(local(f)?);
        let Some(dir) = source.parent() else { continue };
        let sides = dirs.entry(dir).or_insert_with(|| {
            sidecars(dir)
                .into_iter()
                .filter(|p| !audio(p))
                .collect::<Vec<_>>()
        });
        if let Some(path) = best_side(source, "Escuta", sides) {
            if let Ok(sub) = media::timed_text(&path) {
                parts.push(json!({"start":f["start"],"end":f["end"],"sub":sub}))
            }
        }
    }
    Ok(json!(parts))
}
pub fn listening_subs(c: &Connection, key: &str) -> Result<Value> {
    let expected:i64=c.query_row("SELECT COALESCE((SELECT json_array_length(chapters) FROM chapter_sets WHERE listening=?),0)",[key],|r|r.get(0))?;
    if expected > 0 {
        let parts = subtitles(c, key)?;
        if parts.as_array().is_some_and(|a| a.len() as i64 == expected) {
            return Ok(parts);
        }
    }
    Ok(json!([]))
}

// A single encoder avoids adding AAC padding per chapter. Count decoded samples,
// not container durations, so the same timeline works for VBR and mixed formats.
fn render(c: &Connection, key: &str, rev: i64, items: &mut [Value], tmp: &Path) -> Result<()> {
    let mut encoder = media::cmd("ffmpeg")
        .args([
            "-v",
            "error",
            "-nostdin",
            "-f",
            "s16le",
            "-ar",
            "44100",
            "-ac",
            "2",
            "-i",
            "pipe:0",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
        ])
        .arg(tmp)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .spawn()?;
    let result = (|| -> Result<()> {
        let mut input = encoder
            .stdin
            .take()
            .context("Não foi possível preparar a narração")?;
        let mut bytes = 0u64;
        let total = items.len();
        for (i, item) in items.iter_mut().enumerate() {
            ensure!(key.is_empty() || c.execute("UPDATE jobs SET done=?,total=?,detail='Unindo capítulos' WHERE work=? AND revision=? AND state='running'",params![i as i64,total as i64,key,rev])?==1,"A seleção de arquivos mudou.");
            let mut decoder = media::cmd("ffmpeg")
                .args(["-v", "error", "-nostdin", "-xerror", "-i"])
                .arg(local(item)?)
                .args([
                    "-map", "0:a:0", "-vn", "-ac", "2", "-ar", "44100", "-f", "s16le", "pipe:1",
                ])
                .stdout(Stdio::piped())
                .spawn()?;
            let out = decoder.stdout.take().context("Sem áudio")?;
            let copied = std::io::copy(&mut std::io::BufReader::new(out), &mut input);
            let ok = decoder.wait()?.success();
            let n = copied?;
            ensure!(ok && n > 0, "Falha ao ler {}", text(item, "file"));
            let rate = 44100. * 4.;
            item["start"] = json!(bytes as f64 / rate);
            item["duration"] = json!(n as f64 / rate);
            bytes += n;
            item["end"] = json!(bytes as f64 / rate);
        }
        Ok(())
    })();
    if result.is_err() {
        let _ = encoder.kill();
    }
    let status = encoder.wait()?;
    result?;
    ensure!(
        status.success(),
        "O FFmpeg não conseguiu unir os capítulos. Confira o espaço em disco."
    );
    Ok(())
}
pub fn standalone(root: &Path, c: &mut Connection, p: &Value) -> Result<Value> {
    let title = required(p, "title")?;
    let files = paths(p)?;
    let hash = plan_key(&files, true)?;
    let folder = root.join("prepared").join("audiobooks");
    fs::create_dir_all(&folder)?;
    let target = folder.join(format!("audio-{hash}.m4a"));
    let path = target.to_str().context("Caminho inválido")?;
    if let Some(key) = existing(c, path)? {
        if target.is_file() {
            return Ok(json!(key));
        }
    }
    let mut items = archive(c, &files, true, title)?;
    let tmp = folder.join(format!("{}.m4a", id()));
    let result = (|| -> Result<Value> {
        render(c, "", 0, &mut items, &tmp)?;
        ensure!(
            plan_key(&files, true)? == hash,
            "Os capítulos mudaram. Selecione os arquivos novamente."
        );
        let fingerprint = fingerprint(&tmp)?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        fs::rename(&tmp, &target)?;
        let sig = signature(&target)?;
        let key = if let Some(id) = existing(&tx, path)? {
            tx.execute(
                "UPDATE files SET signature=?,digest=?,online=1 WHERE work=?",
                params![sig, fingerprint, id],
            )?;
            refresh(&tx, &id)?;
            id
        } else {
            insert(
                &tx,
                &json!({"path":path,"kind":"Escuta","title":title}),
                &fingerprint,
                &sig,
            )?
        };
        tx.execute("INSERT OR REPLACE INTO chapter_sets(book,listening,inputs,planned,applied,manual,chapters) VALUES(?1,?1,?2,?3,?3,1,?4)",params![key,serde_json::to_string(&files)?,hash,serde_json::to_string(&items)?])?;
        tx.commit()?;
        Ok(json!(key))
    })();
    let _ = fs::remove_file(&tmp);
    result
}
fn manual_sync(c: &Connection, key: &str) -> Result<Option<String>> {
    if can_sync(c, key)? {
        return Ok(None);
    }
    c.query_row(
        "SELECT value FROM annotations WHERE work=? AND field='sync'",
        [key],
        |r| r.get(0),
    )
    .optional()
    .map_err(Into::into)
}
fn ready_to_replace(c: &Connection, key: &str, plan: &Value) -> Result<bool> {
    let Some(saved) = manual_sync(c, key)? else {
        return Ok(true);
    };
    Ok(text(plan, "replace_sync") == saved)
}
pub fn prepare(root: &Path, c: &mut Connection, key: &str, rev: i64) -> Result<()> {
    let saved = rows(
        c,
        "SELECT g.*,w.title,w.path AS bookpath,l.path AS previous FROM chapter_sets g JOIN works w ON w.id=g.book LEFT JOIN works l ON l.id=g.listening WHERE book=?",
        [key],
    )?;
    let plan = &saved[0];
    if plan.is_null()
        || (plan["planned"] == plan["applied"] && Path::new(text(plan, "previous")).is_file())
    {
        return Ok(());
    }
    if !ready_to_replace(c, key, plan)?
        || plan["listening"].is_string() && !can_sync(c, text(plan, "listening"))?
    {
        c.execute("UPDATE chapter_sets SET warning='Tempos manuais preservados. Confira a ordem em Sincronizar narração.' WHERE book=?",[key])?;
        return Ok(());
    }
    let files: Vec<PathBuf> = serde_json::from_str(required(plan, "inputs")?)?;
    let manual = plan["manual"] == 1;
    let digest = required(plan, "planned")?;
    let stored: Option<String> = c
        .query_row(
            "SELECT items FROM chapter_archive WHERE book=? AND planned=?",
            params![key, digest],
            |r| r.get(0),
        )
        .optional()?;
    let archived = stored.is_some();
    let mut items: Vec<Value> = if let Some(items) = stored {
        serde_json::from_str(&items)?
    } else {
        ensure!(
            plan_key(&files, manual)? == digest,
            "Os capítulos mudaram durante a importação."
        );
        let title: String = c.query_row("SELECT title FROM works WHERE id=?", [key], |r| r.get(0))?;
        archive(c, &files, manual, &title)?
    };
    let prior: Vec<Value> = serde_json::from_str(text(plan, "chapters"))?;
    // Adding subtitles should not re-encode a long audiobook or invalidate the speech cache.
    if prior.len() == items.len()
        && prior
            .iter()
            .zip(&items)
            .all(|(a, b)| a["path"] == b["path"] && a["signature"] == b["signature"])
        && Path::new(text(plan, "previous")).is_file()
        && can_sync(c, key)?
    {
        for (item, previous) in items.iter_mut().zip(prior) {
            for field in ["start", "end", "duration"] {
                item[field] = previous[field].clone()
            }
        }
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        ensure!(can_sync(&tx,key)? && tx.execute("UPDATE chapter_sets SET applied=planned,chapters=?,warning='',replace_sync=NULL WHERE book=? AND planned=? AND EXISTS(SELECT 1 FROM jobs WHERE work=book AND state='running' AND revision=?)",params![serde_json::to_string(&items)?,key,digest,rev])?==1,"A seleção mudou.");
        refresh(&tx, text(plan, "listening"))?;
        tx.commit()?;
        return Ok(());
    }
    let folder = root.join("prepared").join("audiobooks");
    fs::create_dir_all(&folder)?;
    let tmp = folder.join(format!("{}.m4a", id()));
    let result = (|| -> Result<()> {
        render(c, key, rev, &mut items, &tmp)?;
        ensure!(
            archived || plan_key(&files, manual)? == digest,
            "Os capítulos mudaram durante o processamento."
        );
        let output = folder.join(format!("{}-{}.m4a", key, digest));
        let path = output.to_str().context("Caminho de áudio inválido")?;
        let hash = fingerprint(&tmp)?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        ensure!(tx.prepare("SELECT 1 FROM jobs JOIN chapter_sets ON work=book WHERE work=? AND revision=? AND state='running' AND planned=?")?.exists(params![key,rev,digest])? && ready_to_replace(&tx,key,plan)?,"A seleção de capítulos mudou.");
        if let Some(listen) = plan["listening"].as_str() {
            ensure!(
                can_sync(&tx, listen)?,
                "Tempos de escuta alterados durante o processamento."
            );
        }
        fs::rename(&tmp, &output)?;
        let sig = signature(&output)?;
        let listen = if let Some(listen) = plan["listening"].as_str() {
            let prev: Vec<Value> = serde_json::from_str(text(plan, "chapters"))?;
            let pos: f64 =
                tx.query_row("SELECT position FROM works WHERE id=?", [listen], |r| {
                    r.get(0)
                })?;
            let next = prev
                .iter()
                .rev()
                .find(|i| i["start"].as_f64().unwrap_or(0.) <= pos)
                .and_then(|chapter| {
                    let item = items.iter().find(|i| i["path"] == chapter["path"])?;
                    Some(
                        item["start"].as_f64()?
                            + (pos - chapter["start"].as_f64()?).min(item["duration"].as_f64()?),
                    )
                })
                .unwrap_or(0.);
            tx.execute("UPDATE works SET path=?,position=?,progress=CASE WHEN position=? THEN progress ELSE '' END WHERE id=?",params![path,next,next,listen])?;
            tx.execute(
                "UPDATE files SET id=?,digest=?,signature=?,online=1 WHERE work=?",
                params![id(), hash, sig, listen],
            )?;
            refresh(&tx, listen)?;
            listen.to_owned()
        } else {
            let listen = insert(
                &tx,
                &json!({"title":plan["title"],"kind":"Escuta","path":path}),
                &hash,
                &sig,
            )?;
            tx.execute("UPDATE parts SET number=NULL WHERE work=?", [&listen])?;
            listen
        };
        if let Some(sync) = manual_sync(&tx, key)? {
            event(
                &tx,
                "priorSync",
                key,
                &json!({"audio":study::attachment(&tx,key)?,"sync":sync}),
            )?;
            tx.execute("DELETE FROM annotations WHERE work=? AND field IN ('sync','syncMeta','syncOrigin')",[key])?;
        }
        attach(&tx, key, "Novel", path, true)?;
        tx.execute("UPDATE chapter_sets SET applied=planned,listening=?,chapters=?,warning='',replace_sync=NULL WHERE book=?",params![listen,serde_json::to_string(&items)?,key])?;
        tx.commit()?;
        Ok(())
    })();
    let _ = fs::remove_file(&tmp);
    result
}
