//! Disposable, profile-local RWKV state. Never store scores: their horizon changes.
//! Only an identical, ordered input prefix can reuse a snapshot.
use super::{Answer, RwkvRuntime, SMALL_MODEL_INT8_SHA256};
use anyhow::{Result, ensure};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write},
    path::Path,
};

pub(super) const STRIDE: usize = 2048;
const BUFFER: usize = 256 * 1024;
const MAX_BYTES: usize = 512 * 1024 * 1024;
const HEADER: usize = 8 + 32;

// Bump the input version if day(), state(), key() or input() change semantics.
fn prefix(events: &[Answer], zone: i64) -> Sha256 {
    let mut hash = Sha256::new();
    hash.update(b"nagi-rwkv-v1");
    hash.update(SMALL_MODEL_INT8_SHA256);
    hash.update(zone.to_le_bytes());
    hash.update((events.len() as u64).to_le_bytes());
    for event in events {
        for field in [&event.card, &event.deck] {
            hash.update((field.len() as u64).to_le_bytes());
            hash.update(field.as_bytes());
        }
        hash.update(event.at.to_le_bytes());
        hash.update([event.grade]);
        hash.update(event.duration.to_le_bytes());
    }
    hash
}

// Buffer the small writes made by the model before hashing them. The size
// limit applies to serialized bytes as well as the early in-memory estimate.
struct Payload<'a> {
    file: &'a mut File,
    hash: Sha256,
    remaining: usize,
}

impl Write for Payload<'_> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > self.remaining {
            return Err(io::Error::other("Cache muito grande"));
        }
        let written = self.file.write(bytes)?;
        self.hash.update(&bytes[..written]);
        self.remaining -= written;
        Ok(written)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.file.flush()
    }
}

pub(super) fn restore(
    runtime: &mut RwkvRuntime,
    file: &Path,
    events: &[Answer],
    zone: i64,
) -> Result<usize> {
    let mut input = File::open(file)?;
    let len = usize::try_from(input.metadata()?.len())?;
    ensure!(
        (HEADER + 1..=HEADER + MAX_BYTES).contains(&len),
        "Tamanho de cache inválido"
    );
    let mut count = [0; 8];
    let mut expected = [0; 32];
    input.read_exact(&mut count)?;
    input.read_exact(&mut expected)?;
    let n = usize::try_from(u64::from_le_bytes(count))?;
    ensure!(n > 0 && n <= events.len(), "Histórico reduzido");
    // Verify the entire payload before allowing it to affect model state.
    // Rewind the same open file so an atomic replacement cannot swap it.
    let mut hash = prefix(&events[..n], zone);
    let size = len - HEADER;
    let mut buffer = vec![0; BUFFER];
    let mut left = size;
    while left != 0 {
        let chunk = &mut buffer[..left.min(BUFFER)];
        input.read_exact(chunk)?;
        hash.update(&*chunk);
        left -= chunk.len();
    }
    ensure!(
        <[u8; 32]>::from(hash.finalize()) == expected,
        "Histórico ou cache alterado"
    );
    input.seek(SeekFrom::Start(HEADER as u64))?;
    // The runtime also verifies model fingerprint, format, precision and lengths.
    runtime.read_snapshot(&mut BufReader::with_capacity(BUFFER, input), size as u64)?;
    Ok(n)
}

pub(super) fn save(runtime: &RwkvRuntime, file: &Path, events: &[Answer], zone: i64) -> Result<()> {
    let stats = runtime.stats();
    let estimate = stats.card_state_bytes
        + stats.note_state_bytes
        + stats.shared_state_bytes
        + stats.feature_state_bytes;
    ensure!(estimate <= MAX_BYTES, "Estado muito grande");
    crate::cloud::atomic(file, |f| {
        f.write_all(&(events.len() as u64).to_le_bytes())?;
        f.write_all(&[0; 32])?;
        let mut payload = Payload {
            file: f,
            hash: prefix(events, zone),
            remaining: MAX_BYTES,
        };
        {
            let mut out = BufWriter::with_capacity(BUFFER, &mut payload);
            runtime.write_snapshot(&mut out)?;
            out.flush()?;
        }
        let checksum = payload.hash.finalize();
        f.seek(SeekFrom::Start(8))?;
        f.write_all(&checksum)?;
        Ok(())
    })
}
