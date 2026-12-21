use super::*;
use prost::Message;
use std::fs::{self, File};
use std::io::{Read, Write};
use zip::ZipArchive;

// Anki's MediaEntries protobuf. The array order determines the ZIP member number.
#[derive(Message, Clone)]
struct Manifest {
    #[prost(message, repeated, tag = "1")]
    entries: Vec<Member>,
}
#[derive(Message, Clone)]
struct Member {
    #[prost(string, tag = "1")]
    name: String,
    #[prost(uint32, tag = "2")]
    size: u32,
    #[prost(bytes = "vec", tag = "3")]
    sha1: Vec<u8>,
}
const MIB: u64 = 1024 * 1024;
fn unpack(input: impl Read, modern: bool, out: &mut impl Write, limit: u64) -> Result<u64> {
    fn copy(reader: impl Read, output: &mut impl Write, limit: u64) -> Result<u64> {
        let count = std::io::copy(&mut reader.take(limit + 1), output)?;
        ensure!(count <= limit, "Arquivo interno grande demais");
        Ok(count)
    }
    if modern {
        let mut decoder = zstd::Decoder::new(input)?;
        decoder.window_log_max(27)?;
        copy(decoder, out, limit)
    } else {
        copy(input, out, limit)
    }
}
struct Temporary(PathBuf);
impl Drop for Temporary {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
        for suffix in ["-wal", "-shm", "-journal"] {
            let mut side = self.0.clone().into_os_string();
            side.push(suffix);
            let _ = fs::remove_file(side);
        }
    }
}
pub struct Package {
    pub db: Connection,
    _file: Temporary,
    zip: ZipArchive<File>,
    pub format: String,
    pub key: String,
    media: HashMap<String, (String, Option<Member>)>,
    cache: HashMap<String, Option<String>>,
    pub written: Vec<PathBuf>,
    pub missing: Vec<String>,
    bytes: u64,
}
impl Package {
    pub fn open(root: &Path, path: &str) -> Result<Self> {
        let path = media::verify_file(path, &["apkg"])?;
        let file = File::open(path)?;
        let meta = file.metadata()?;
        let mut zip = ZipArchive::new(file).context("Pacote .apkg inválido ou incompleto")?;
        ensure!(zip.len() <= 500_000, "Pacote com arquivos demais");
        // New exports also ship a misleading legacy database with a single note.
        let name = [
            "collection.anki21b",
            "collection.anki21",
            "collection.anki2",
        ]
        .into_iter()
        .find(|n| zip.index_for_name(n).is_some())
        .context("Coleção do Anki ausente")?;
        let modern = name.ends_with('b');
        let tmp = Temporary(root.join(format!("apkg-{}.sqlite", Uuid::new_v4())));
        let mut copy = File::create_new(&tmp.0)?;
        unpack(zip.by_name(name)?, modern, &mut copy, 1024 * MIB)
            .context("Falha ao abrir a coleção")?;
        drop(copy);
        let db = Connection::open_with_flags(&tmp.0, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        // Anki's WITHOUT ROWID fields table needs this collation even for scans.
        db.create_collation("unicase", |a, b| a.to_lowercase().cmp(&b.to_lowercase()))?;
        db.execute_batch(
            "PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY;",
        )?;
        ensure!(db.query_row("SELECT count(*) FROM sqlite_schema WHERE type='table' AND name IN ('cards','notes')",[],|r|r.get::<_,i64>(0))?==2,"Tabelas do Anki ausentes");
        let mut manifest = vec![];
        if zip.index_for_name("media").is_some() {
            unpack(zip.by_name("media")?, modern, &mut manifest, 96 * MIB)
                .context("Índice de mídia inválido")?;
        }
        let mut media = HashMap::new();
        if modern {
            for (i, m) in Manifest::decode(&manifest[..])?
                .entries
                .into_iter()
                .enumerate()
            {
                media.insert(m.name.clone(), (i.to_string(), Some(m)));
            }
        } else if !manifest.is_empty() {
            for (id, n) in serde_json::from_slice::<HashMap<String, String>>(&manifest)? {
                if id.parse::<u32>().is_ok() {
                    media.insert(n, (id, None));
                }
            }
        }
        let key = format!(
            "{}-{:?}-{}-{}",
            meta.len(),
            meta.modified()?,
            zip.len(),
            zip.by_name(name)?.crc32()
        );
        Ok(Self {
            db,
            _file: tmp,
            zip,
            format: name.into(),
            key,
            media,
            cache: HashMap::new(),
            written: vec![],
            missing: vec![],
            bytes: 0,
        })
    }
    pub fn count(&self) -> usize {
        self.media.len()
    }
    pub fn resolve(&mut self, root: &Path, raw: &str) -> Result<Option<String>> {
        let decoded = percent_encoding::percent_decode_str(raw).decode_utf8_lossy();
        let name = if self.media.contains_key(raw) {
            raw
        } else {
            decoded.as_ref()
        };
        if let Some(file) = self.cache.get(name) {
            return Ok(file.clone());
        }
        let mut result = None;
        if let Some((id, info)) = self.media.get(name)
            && self.zip.index_for_name(id).is_some()
        {
            let mut bytes = Vec::new();
            self.bytes += unpack(self.zip.by_name(id)?, info.is_some(), &mut bytes, 64 * MIB)
                .with_context(|| format!("Anexo corrompido ou maior que 64 MB · {name}"))?;
            ensure!(
                self.bytes <= 16 * 1024 * MIB,
                "O conteúdo descompactado ultrapassa 16 GB"
            );
            if let Some(m) = info {
                ensure!(
                    m.size as usize == bytes.len()
                        && m.sha1 == sha1::Sha1::digest(&bytes).as_slice(),
                    "Anexo inconsistente · {name}"
                );
            }
            if let Some(ext) = file_type(&bytes, name) {
                // Never use the original filename as a path, or execute templates.
                let path = root
                    .join("media")
                    .join(format!("anki-{:x}.{ext}", Sha256::digest(&bytes)));
                if !path.exists() {
                    let mut out = File::create_new(&path)?;
                    self.written.push(path.clone());
                    out.write_all(&bytes)?;
                }
                result = Some(path.to_string_lossy().into_owned());
            }
        }
        if result.is_none() {
            self.missing.push(raw.to_owned())
        }
        self.cache.insert(name.to_string(), result.clone());
        Ok(result)
    }
    pub fn found(&self) -> usize {
        self.cache.len() - self.missing.len()
    }
    pub fn rollback(&self) {
        for f in &self.written {
            let _ = fs::remove_file(f);
        }
    }
}
fn file_type(b: &[u8], name: &str) -> Option<&'static str> {
    Some(if b.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if b.starts_with(&[255, 216, 255]) {
        "jpg"
    } else if b.starts_with(b"GIF8") {
        "gif"
    } else if b.get(8..12) == Some(b"WEBP") {
        "webp"
    } else if b.get(4..12) == Some(b"ftypavif") {
        "avif"
    } else if b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WAVE") {
        "wav"
    } else if b.starts_with(b"OggS") {
        "ogg"
    } else if b.starts_with(b"fLaC") {
        "flac"
    } else if b.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) {
        "webm"
    } else if b.get(4..8) == Some(b"ftyp") {
        "m4a"
    } else if b.starts_with(b"ID3") || matches!(b,[255,x,..] if *x>=224) {
        if name.to_lowercase().ends_with(".aac") {
            "aac"
        } else {
            "mp3"
        }
    } else if name.to_lowercase().ends_with(".svg") && b.len() < 2_000_000 {
        // Kanji Colorizer diagrams are only displayed as images, never inline markup.
        let svg = std::str::from_utf8(b).ok()?.to_ascii_lowercase();
        if !svg.contains("<svg")
            || [
                "<script",
                "<foreignobject",
                "<!entity",
                "<image",
                "href=",
                "onload=",
                "javascript:",
                "<iframe",
                "<animate",
            ]
            .iter()
            .any(|v| svg.contains(v))
        {
            return None;
        }
        "svg"
    } else {
        return None;
    })
}
