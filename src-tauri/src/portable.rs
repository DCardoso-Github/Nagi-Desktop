//! Offline processing extension. Only files listed at build time are accepted.
use anyhow::{Context, Result, ensure};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

const MODULES: [(&str, &str); 3] = [
    (
        "Alinhamento",
        include_str!("../engine-manifests/Alinhamento.json"),
    ),
    ("SubThx", include_str!("../engine-manifests/SubThx.json")),
    ("CUDA", include_str!("../engine-manifests/CUDA.json")),
];
static INSTALL: Mutex<()> = Mutex::new(());
fn destination(base: &Path) -> PathBuf {
    let mut hash = Sha256::new();
    for (_, list) in MODULES {
        hash.update(list.replace('\r', "").as_bytes());
    }
    base.join(format!("IA-{:x}", hash.finalize()))
}
pub fn directory() -> Result<PathBuf> {
    let base = super::accelerator::engines()?;
    let target = destination(&base);
    Ok(if target.join("installed").is_file() {
        target
    } else {
        base
    })
}
pub fn installed() -> Result<bool> {
    Ok(destination(&super::accelerator::engines()?)
        .join("installed")
        .is_file())
}
fn verified_copy(src: &Path, dest: &Path, expected: &str) -> Result<()> {
    let mut file = fs::File::open(src)
        .with_context(|| format!("Arquivo ausente no pacote de IA: {}", src.display()))?;
    ensure!(file.metadata()?.is_file(), "Arquivo inválido.");
    fs::create_dir_all(dest.parent().context("Diretório inválido")?)?;
    let mut out = fs::File::create_new(dest)?;
    let mut hash = Sha256::new();
    let mut buf = vec![0; 1024 * 256];
    loop {
        let len = file.read(&mut buf)?;
        if len == 0 {
            break;
        }
        hash.update(&buf[..len]);
        out.write_all(&buf[..len])?;
    }
    ensure!(
        format!("{:x}", hash.finalize()) == expected,
        "Arquivo diferente da versão esperada: {}",
        src.display()
    );
    Ok(())
}
pub fn install(source: &Path) -> Result<bool> {
    let _lock = INSTALL
        .try_lock()
        .map_err(|_| anyhow::anyhow!("Instalação em andamento."))?;
    let base = super::accelerator::engines()?;
    let dest = destination(&base);
    if dest.join("installed").is_file() {
        return Ok(false);
    }
    ensure!(
        source.is_absolute() && source.is_dir(),
        "Escolha a pasta Nagi-IA."
    );
    let source = if source.join("Motores").is_dir() {
        source.join("Motores")
    } else {
        source.to_owned()
    };
    let tmp = base.join(format!(".staging-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&base)?;
    fs::create_dir(&tmp)?;
    let result = (|| -> Result<bool> {
        for (name, json) in MODULES {
            let files: BTreeMap<String, String> = serde_json::from_str(json)?;
            for (file, sha) in files {
                let rel = Path::new(name).join(file);
                ensure!(
                    rel.components()
                        .all(|p| matches!(p, std::path::Component::Normal(_))),
                    "Manifesto inválido"
                );
                verified_copy(&source.join(&rel), &tmp.join(&rel), &sha)?;
            }
        }
        fs::write(tmp.join("installed"), env!("CARGO_PKG_VERSION"))?;
        fs::rename(&tmp, &dest)?;
        Ok(true)
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(tmp);
    }
    result
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_changed_file() -> Result<()> {
        let tmp = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&tmp)?;
        let src = tmp.join("input");
        fs::write(&src, b"sample")?;
        let digest = format!("{:x}", Sha256::digest(b"sample"));
        verified_copy(&src, &tmp.join("good"), &digest)?;
        fs::write(&src, b"changed")?;
        assert!(verified_copy(&src, &tmp.join("bad"), &digest).is_err());
        fs::remove_dir_all(tmp)?;
        Ok(())
    }
    #[test]
    fn package_paths_are_relative() {
        for (_, list) in MODULES {
            let files: BTreeMap<String, String> = serde_json::from_str(list).unwrap();
            assert!(!files.is_empty());
            for (p, sha) in files {
                assert!(
                    Path::new(&p)
                        .components()
                        .all(|c| matches!(c, std::path::Component::Normal(_)))
                );
                assert_eq!(sha.len(), 64);
            }
        }
    }
}
