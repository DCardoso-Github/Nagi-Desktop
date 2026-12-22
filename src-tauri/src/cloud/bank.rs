//! Optional, read-only embedded pronunciation bank. A different local bank
//! always wins. Never follow a filename from a peer.
use super::*;
const MAX: u64 = 12 << 30;
fn digest(path: &Path) -> Result<String> {
    let mut sha = Sha256::new();
    let n = std::io::copy(&mut fs::File::open(path)?.take(MAX + 1), &mut sha)?;
    ensure!(
        (1..=MAX).contains(&n),
        "Banco de áudio vazio ou acima de 12 GiB."
    );
    Ok(format!("{:x}", sha.finalize()))
}
pub(super) fn exchange(
    root: &Path,
    base: &Path,
    c: &Connection,
    peers: BTreeSet<String>,
) -> Result<Option<String>> {
    let shared = folder(base, "voices")?;
    if let Some(path) = pronunciation::mobile_bank(c)? {
        let key = digest(&path)?;
        let out = child(&shared, &format!("{key}.db"))?;
        if !out.try_exists()? {
            atomic(&out, |file| {
                let n = std::io::copy(&mut fs::File::open(&path)?.take(MAX + 1), file)?;
                ensure!(
                    n <= MAX && digest(&path)? == key,
                    "O banco de pronúncia mudou durante a cópia."
                );
                Ok(())
            })?;
        }
        return Ok(Some(key));
    }
    ensure!(
        !c.prepare("SELECT 1 FROM settings WHERE key='pronunciation' AND value<>''")?
            .exists([])?,
        "Já existe um banco local diferente. A escolha foi preservada."
    );
    if peers.is_empty() {
        return Ok(None);
    }
    ensure!(
        peers.len() == 1,
        "Existem bancos diferentes na pasta. Selecione a cópia local em Pronúncia."
    );
    let key = peers.into_iter().next().unwrap();
    ensure!(
        key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit()),
        "Referência de banco inválida."
    );
    let source = child(&shared, &format!("{key}.db"))?;
    let dir = folder(&folder(&root.canonicalize()?, "cloud-voice")?, &key)?;
    let target = child(&dir, "android.db")?;
    if !target.try_exists()? {
        atomic(&target, |file| {
            let mut hasher = Sha256::new();
            let mut reader = fs::File::open(&source)?.take(MAX + 1);
            let mut chunk = [0u8; 65536];
            loop {
                let n = reader.read(&mut chunk)?;
                if n == 0 {
                    break;
                }
                ensure!(reader.limit() != 0, "Banco muito grande.");
                hasher.update(&chunk[..n]);
                file.write_all(&chunk[..n])?;
            }
            ensure!(
                format!("{:x}", hasher.finalize()) == key,
                "Banco incompleto ou corrompido."
            );
            Ok(())
        })?;
    } else {
        ensure!(digest(&target)? == key, "O banco local foi modificado.");
    }
    let db = Connection::open_with_flags(&target, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    db.execute_batch("PRAGMA trusted_schema=OFF;PRAGMA query_only=ON;")?;
    ensure!(db.query_row("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('android','entries')",[],|r|r.get::<_,i64>(0))?==2,"Banco incompatível.");
    db.prepare("SELECT e.expression,e.reading,a.data FROM entries e JOIN android a ON a.source=e.source AND a.file=e.file LIMIT 0")?;
    c.execute("INSERT INTO settings VALUES('pronunciation',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE settings.value=''",[target.to_string_lossy()])?;
    Ok(Some(key))
}
