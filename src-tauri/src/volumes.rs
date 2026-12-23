//! Import loose scans without moving the originals. All member names used for
//! local writes are generated here, including for RAR (7-Zip streams to stdout).
use super::*;
use std::io::{Write, copy};
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

const LIMIT: u64 = 512 * 1024 * 1024;
fn image(p: &Path) -> bool {
    matches!(ext(p).as_str(), "jpg" | "jpeg" | "webp" | "png")
}
fn archive(p: &Path) -> bool {
    matches!(ext(p).as_str(), "zip" | "cbz" | "pdf" | "rar" | "cbr") || comic_epub(p)
}
fn hidden(p: &Path) -> bool {
    p.components().any(|x| x.as_os_str() == "__MACOSX")
}
fn pages(dir: &Path) -> Result<Vec<PathBuf>> {
    let mut items = vec![];
    for item in fs::read_dir(dir)? {
        let entry = item?;
        if entry.file_type()?.is_file() && image(&entry.path()) {
            items.push(entry.path());
        }
    }
    items.sort();
    Ok(items)
}
const MARKER: &str = "mokuromanager-export.json";

fn valid_rel(rel: &str) -> bool {
    rel.split('/').count() <= 2
        && rel.split('/').all(|x| {
            !x.trim().is_empty() && !matches!(x, "." | "..") && !x.contains(['\\', ':', '\0'])
        })
}
fn manifest(z: &mut ZipArchive<fs::File>) -> Result<Vec<String>> {
    if z.index_for_name(MARKER).is_none() {
        return Ok(vec![]);
    }
    let entry = z.by_name(MARKER)?;
    ensure!(entry.size() <= 1_000_000, "Índice de volumes muito grande");
    let info: Value = serde_json::from_reader(entry.take(1_000_001))?;
    ensure!(
        info["format"] == 1 && info["app"] == "mokuro manager",
        "Índice de volumes incompatível"
    );
    let list: Vec<String> = serde_json::from_value(info["volumes"].clone())?;
    ensure!(
        !list.is_empty()
            && list.len() <= 2000
            && list.iter().all(|s| valid_rel(s))
            && list.iter().collect::<BTreeSet<_>>().len() == list.len(),
        "Lista de volumes inválida"
    );
    Ok(list)
}
fn add_archive(path: &Path, list: &mut Vec<Value>) -> Result<()> {
    if matches!(ext(path).as_str(), "zip" | "cbz") {
        let mut z = ZipArchive::new(fs::File::open(path)?)?;
        let entries = manifest(&mut z)?;
        if !entries.is_empty() {
            for (i, rel) in entries.into_iter().enumerate() {
                let title = rel.rsplit('/').next().unwrap();
                list.push(json!({"path":path,"title":title,"member":rel,"position":i+1}));
            }
            return Ok(());
        }
    }
    list.push(json!({"path":path,"title":stem(path)}));
    Ok(())
}

// Copy only images and the matching sidecar. Never resolve archive member names on disk.
fn unpack_volume(root: &Path, input: &Path, rel: &str) -> Result<PathBuf> {
    let mut source = ZipArchive::new(fs::File::open(input)?)?;
    ensure!(
        manifest(&mut source)?.iter().any(|s| s == rel),
        "Volume ausente no índice"
    );
    let prefix = format!("{rel}/");
    let side = format!("{rel}.mokuro");
    let mut names = source
        .file_names()
        .filter(|s| *s == side || s.starts_with(&prefix) && image(Path::new(s)))
        .map(str::to_owned)
        .collect::<Vec<_>>();
    ensure!(
        names.len() <= 5001 && names.iter().any(|s| s != &side),
        "Confira as páginas do volume."
    );
    names.sort();
    let dir = root.join("prepared/volumes");
    fs::create_dir_all(&dir)?;
    let tmp = dir.join(format!("{}.tmp", id()));
    let file = fs::File::create_new(&tmp)?;
    let result = (|| -> Result<PathBuf> {
        let mut writer = ZipWriter::new(file);
        let mut size = 0;
        for entry in &names {
            let name = entry.strip_prefix(&prefix).unwrap_or("volume.mokuro");
            ensure!(
                !name.contains(['\\', ':', '\0'])
                    && name.split('/').all(|v| !matches!(v, "" | ".." | ".")),
                "Nome de página inválido"
            );
            writer.start_file(name, opts())?;
            size += copy(
                &mut source.by_name(entry)?.take(LIMIT - size + 1),
                &mut writer,
            )?;
            ensure!(size <= LIMIT, "Volume acima de 512 MB");
        }
        drop(writer.finish()?);
        let dest = dir.join(format!("{}.cbz", fingerprint(&tmp)?));
        if !dest.exists() {
            fs::rename(&tmp, &dest)?;
        }
        Ok(dest)
    })();
    let _ = fs::remove_file(tmp);
    result
}

fn collect(dir: &Path, list: &mut Vec<Value>, depth: u32) -> Result<()> {
    ensure!(depth < 32 && list.len() < 2000, "Selecione uma pasta menor");
    if hidden(dir) {
        return Ok(());
    }
    let count = pages(dir)?.len();
    if count > 0 {
        list.push(json!({"path":dir,"title":dir.file_name().unwrap_or_default().to_string_lossy(),"pages":count}));
    }
    for item in fs::read_dir(dir)? {
        let e = item?;
        let ty = e.file_type()?;
        if ty.is_symlink() {
            continue;
        }
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if ty.is_dir() && e.metadata()?.file_attributes() & 0x400 != 0 {
                continue;
            }
        }
        let path = e.path();
        if ty.is_dir() {
            collect(&path, list, depth + 1)?
        } else if ty.is_file() && archive(&path) {
            add_archive(&path, list)?;
        }
    }
    Ok(())
}
pub(super) fn plan(root: &Path, p: &Value) -> Result<Value> {
    let dir = Path::new(required(p, "path")?);
    if dir.is_file() && dir.is_absolute() && archive(dir) {
        let mut list = vec![];
        add_archive(dir, &mut list)?;
        return Ok(json!(list));
    }
    let a = dir.canonicalize()?;
    let b = root.canonicalize()?;
    ensure!(
        dir.is_absolute() && dir.is_dir() && !a.starts_with(&b) && !b.starts_with(&a),
        "Escolha uma pasta de mangás fora dos dados do aplicativo."
    );
    let mut list = vec![];
    collect(dir, &mut list, 0)?;
    ensure!(
        !list.is_empty(),
        "Não encontrei volumes ou imagens nesta pasta."
    );
    Ok(json!(list))
}
fn opts() -> SimpleFileOptions {
    SimpleFileOptions::default().compression_method(CompressionMethod::Stored)
}
fn rar_members(path: &Path) -> Result<Vec<PathBuf>> {
    let out = media::cmd("7z")
        .args(["l", "-slt", "-ba", "-sccUTF-8", "-p-", "--"])
        .arg(path)
        .stdin(Stdio::null())
        .output()
        .context("Instale o 7-Zip para ler arquivos RAR/CBR")?;
    ensure!(
        out.status.success(),
        "O 7-Zip não conseguiu ler este arquivo"
    );
    let mut list = String::from_utf8(out.stdout)?
        .lines()
        .filter_map(|s| s.strip_prefix("Path = "))
        .map(PathBuf::from)
        .filter(|p| !hidden(p) && (image(p) || ext(p) == "mokuro"))
        .collect::<Vec<_>>();
    list.sort();
    Ok(list)
}
fn pack(
    root: &Path,
    paths: &[PathBuf],
    rar: Option<&Path>,
    side: Option<&Path>,
) -> Result<PathBuf> {
    ensure!(
        paths.iter().any(|x| image(x)) && paths.len() <= 5000,
        "Confira a quantidade de páginas."
    );
    let dir = root.join("prepared/volumes");
    fs::create_dir_all(&dir)?;
    let tmp = dir.join(format!("{}.tmp", id()));
    let file = fs::File::create_new(&tmp)?;
    let write = || -> Result<PathBuf> {
        let mut z = ZipWriter::new(file);
        let mut bytes = 0;
        let mut unique = BTreeSet::new();
        for (i, f) in paths.iter().enumerate() {
            let base = f.file_name().context("Nome inválido")?.to_string_lossy();
            let entry = if rar.is_some() {
                f.to_string_lossy().replace('\\', "/")
            } else {
                base.into_owned()
            };
            ensure!(
                !entry.starts_with('/')
                    && !entry.contains(':')
                    && !entry.split('/').any(|v| v == ".." || v.is_empty())
                    && unique.insert(entry.clone()),
                "Nome de página inválido ou repetido na posição {}",
                i + 1
            );
            z.start_file(entry, opts())?;
            let n = if let Some(source) = rar {
                let mut child = media::cmd("7z")
                    .args(["e", "-so", "-spd", "-p-", "--"])
                    .arg(source)
                    .arg(f)
                    .stdin(Stdio::null())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::null())
                    .spawn()?;
                let n = copy(
                    &mut child.stdout.take().unwrap().take(LIMIT - bytes + 1),
                    &mut z,
                );
                if n.is_err() || n.as_ref().is_ok_and(|n| *n + bytes > LIMIT) {
                    let _ = child.kill();
                }
                let ok = child.wait()?.success();
                ensure!(ok, "Falha ao ler a página {}", i + 1);
                n?
            } else {
                copy(&mut fs::File::open(f)?.take(LIMIT - bytes + 1), &mut z)?
            };
            bytes += n;
            ensure!(
                n > 0 && bytes <= LIMIT,
                "Página vazia ou volume acima de 512 MB."
            );
        }
        if let Some(path) = side {
            let data = media::timed_text(path)?;
            serde_json::from_str::<Value>(&data)?;
            z.start_file("volume.mokuro", opts())?;
            z.write_all(data.as_bytes())?;
        }
        drop(z.finish()?);
        let hash = fingerprint(&tmp)?;
        let dest = dir.join(format!("{hash}.cbz"));
        if !dest.exists() {
            fs::rename(&tmp, &dest)?
        }
        Ok(dest)
    };
    let result = write();
    let _ = fs::remove_file(tmp);
    result
}
pub(super) fn import(root: &Path, c: &mut Connection, p: &Value) -> Result<Value> {
    let input = Path::new(required(p, "path")?);
    ensure!(input.is_absolute(), "Selecione uma pasta ou arquivo.");
    let member = p["member"].as_str();
    let path = if let Some(rel) = member {
        unpack_volume(root, input, rel)?
    } else if p["files"].is_array() {
        let files: Vec<String> = serde_json::from_value(p["files"].clone())?;
        let scans = files
            .iter()
            .map(|s| media::verify_file(s, &["jpg", "jpeg", "png", "webp"]))
            .collect::<Result<Vec<_>>>()?;
        pack(root, &scans, None, None)?
    } else if input.is_dir() {
        let side = input.with_extension("mokuro");
        let inner = fs::read_dir(input)?
            .flatten()
            .map(|e| e.path())
            .find(|path| ext(path) == "mokuro" && path.is_file());
        let meta = if side.is_file() { Some(side) } else { inner };
        pack(root, &pages(input)?, None, meta.as_deref())?
    } else if matches!(ext(input).as_str(), "rar" | "cbr") {
        pack(root, &rar_members(input)?, Some(input), None)?
    } else {
        ensure!(
            image(input) || archive(input),
            "Formato de mangá não suportado"
        );
        input.to_owned()
    };
    let key = manual(
        c,
        &json!({"path":path,"title":required(p,"title")?,"kind":"Mangá"}),
    )?;
    if let Some(shelf) = p["shelf"].as_str().filter(|s| !s.trim().is_empty()) {
        c.execute(
            "INSERT OR IGNORE INTO shelves VALUES(?,?)",
            params![key.as_str(), shelf.trim()],
        )?;
    }
    if let Some((series, _)) = member.and_then(|rel| rel.split_once('/')) {
        let mut z = ZipArchive::new(fs::File::open(&path)?)?;
        let info = z
            .by_name("volume.mokuro")
            .ok()
            .and_then(|v| serde_json::from_reader::<_, Value>(v.take(16_000_000)).ok());
        let number = info
            .as_ref()
            .and_then(|v| v["nagi_number"].as_i64())
            .filter(|n| (0..=99999).contains(n))
            .unwrap_or_else(|| p["position"].as_i64().unwrap_or(1));
        batch(
            root, c,
            &json!({"action":"series","name":series,"ids":[key],"start":number}),
        )?;
    }
    Ok(key)
}
pub(super) fn info(c: &Connection, p: &Value) -> Result<Value> {
    let key = required(p, "work")?;
    ensure!(data::work(c, key)?.1 == "Mangá", "Escolha um mangá");
    rows(
        c,
        "SELECT number,layout FROM page_layouts WHERE work=? ORDER BY number",
        [key],
    )
}
fn write_volume(
    c: &Connection,
    p: &Value,
    writer: &mut ZipWriter<fs::File>,
    label: &str,
    meta: &mut Value,
) -> Result<usize> {
    let key = required(p, "work")?;
    let (raw, kind, _) = data::work(c, key)?;
    let source = Path::new(&raw);
    ensure!(
        kind == "Mangá"
            && (image(source) || matches!(ext(source).as_str(), "zip" | "cbz" | "epub")),
        "Exporte um volume de imagens, ZIP ou CBZ."
    );
    let pages = p["pages"].as_array().context("Faltam as páginas")?;
    ensure!(
        !pages.is_empty() && pages.len() <= 5000,
        "Número de páginas inválido"
    );
    let mut input = if image(source) {
        None
    } else {
        Some(ZipArchive::new(fs::File::open(source)?)?)
    };
    let mut records = vec![];
    let mut bytes = 0;
    for (i, page) in pages.iter().enumerate() {
        let original = required(page, "file")?;
        ensure!(image(Path::new(original)), "Página inválida");
        let filename = format!("{:05}.{}", i + 1, ext(Path::new(original)));
        writer.start_file(format!("{label}/{filename}"), opts())?;
        let mut reader: Box<dyn Read + '_> = if let Some(z) = input.as_mut() {
            Box::new(z.by_name(original)?)
        } else {
            Box::new(fs::File::open(source)?)
        };
        bytes += copy(&mut reader.by_ref().take(LIMIT - bytes + 1), writer)?;
        ensure!(bytes <= LIMIT, "Volume muito grande");
        let mut data = page["data"].clone();
        data["img_path"] = json!(filename);
        records.push(data);
    }
    meta["pages"] = json!(records);
    writer.start_file(format!("{label}.mokuro"), opts())?;
    writer.write_all(meta.to_string().as_bytes())?;
    Ok(pages.len())
}
fn safe_label(s: &str) -> String {
    let name = s
        .chars()
        .map(|v| {
            if v.is_control() || r#"\/:*?"<>|"#.contains(v) {
                '_'
            } else {
                v
            }
        })
        .take(100)
        .collect::<String>();
    let label = name.trim_matches([' ', '.']);
    if label.is_empty() {
        "Volume".to_owned()
    } else {
        label.to_owned()
    }
}
pub(super) fn export(c: &Connection, p: &Value) -> Result<Value> {
    let dest = Path::new(required(p, "path")?);
    ensure!(
        dest.is_absolute() && ext(dest) == "zip",
        "Escolha um novo arquivo ZIP"
    );
    let inputs = p["volumes"].as_array().context("Selecione os volumes")?;
    ensure!(
        !inputs.is_empty() && inputs.len() <= 2000,
        "Confira a quantidade de volumes"
    );
    let file =
        fs::File::create_new(dest).context("Escolha um nome de ZIP que ainda não existe.")?;
    let write = || -> Result<usize> {
        let mut writer = ZipWriter::new(file);
        let mut labels = vec![];
        let mut used = BTreeSet::new();
        let mut count = 0;
        for input in inputs {
            let key = required(input, "work")?;
            let (title,series,series_id,number):(String,Option<String>,Option<String>,Option<i64>)=c.query_row("SELECT w.title,s.name,s.id,p.number FROM works w LEFT JOIN parts p ON p.work=w.id LEFT JOIN editions e ON e.id=p.edition LEFT JOIN series s ON s.id=e.series WHERE w.id=?",[key],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?)))?;
            let mut label = safe_label(&title);
            if inputs.len() > 1 {
                if let Some(name) = &series {
                    label = format!("{}/{}", safe_label(name), label)
                }
            }
            let original = label.clone();
            let mut n = 1;
            while !used.insert(label.to_lowercase()) {
                n += 1;
                label = format!("{original} ({n})")
            }
            let mut meta = json!({"version":"0.2.0","title":series.unwrap_or_else(||title.clone()),"volume":title,"title_uuid":series_id.unwrap_or_else(id),"volume_uuid":key,"nagi_number":number});
            count += write_volume(c, input, &mut writer, &label, &mut meta)?;
            labels.push(label);
        }
        if labels.len() > 1 {
            writer.start_file(MARKER, opts())?;
            writer.write_all(
                json!({"app":"mokuro manager","format":1,"volumes":labels})
                    .to_string()
                    .as_bytes(),
            )?;
        }
        writer.finish()?;
        Ok(count)
    };
    let result = write();
    if result.is_err() {
        let _ = fs::remove_file(dest);
    }
    Ok(json!(result?))
}
