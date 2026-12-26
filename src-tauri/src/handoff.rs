//! User-initiated, one-use transfer. One temporary TLS server, one operation, no file API.
use super::*;
use rustls::{ServerConfig, ServerConnection, StreamOwned, pki_types::PrivatePkcs8KeyDer};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Write, Seek},
    net::{Ipv4Addr, TcpListener, UdpSocket},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
use uuid::Uuid;
static CURRENT: Mutex<Option<(String, Value)>> = Mutex::new(None);
fn status(id: &str, v: Option<Value>) -> Option<Value> {
    let mut guard = CURRENT.lock().ok()?;
    let (key, current) = guard.as_mut()?;
    if key != id {
        return None;
    }
    if let Some(new) = v {
        *current = new;
    }
    Some(current.clone())
}
const RESUME: &[u8] = b"nagi-works/2";
static RECEIVING: Mutex<()> = Mutex::new(());

fn prefix(file: &mut File, size: u64) -> Result<[u8;32]> {
    file.rewind()?;
    let mut digest = Sha256::new();
    ensure!(std::io::copy(&mut file.take(size), &mut digest)? == size, "Pacote incompleto");
    Ok(digest.finalize().into())
}

// Called only after the one-time code check. Both ends explicitly agree before appending.
fn send_offset(s: &mut (impl Read + Write), file: &mut File) -> Result<()> {
    let mut bytes = [0;8];
    s.read_exact(&mut bytes)?;
    let offset = u64::from_be_bytes(bytes);
    ensure!(offset <= file.metadata()?.len(), "Posição inválida");
    if offset > 0 {
        s.write_all(&prefix(file, offset)?)?;
        s.flush()?;
        let mut ok = [0];
        s.read_exact(&mut ok)?;
        if ok[0] != 1 { file.rewind()?; }
    }
    Ok(())
}

fn receive_offset(s: &mut (impl Read + Write), file: &mut File, size: u64) -> Result<u64> {
    let mut offset = file.metadata()?.len().min(size);
    s.write_all(&offset.to_be_bytes())?;
    s.flush()?;
    if offset > 0 {
        let mut digest = [0;32];
        s.read_exact(&mut digest)?;
        if digest != prefix(file, offset)? { offset = 0; file.rewind()?; }
        s.write_all(&[(offset > 0) as u8])?;
        s.flush()?;
    }
    file.set_len(offset)?;
    Ok(offset)
}

#[test]
fn resume_only_appends_a_verified_prefix() -> Result<()> {
    let path=std::env::temp_dir().join(Uuid::new_v4().to_string());
    let mut f=File::options().create_new(true).write(true).read(true).open(&path)?;
    f.write_all(b"test")?;
    for (digest,expected) in [(prefix(&mut f,4)?,4),([0;32],0)] {
        let mut reply=std::io::Cursor::new([vec![0;8],digest.to_vec()].concat());
        assert_eq!(receive_offset(&mut reply,&mut f,6)?,expected);
        assert_eq!(f.metadata()?.len(),expected);
        assert_eq!(f.stream_position()?,expected);
    }
    drop(f);
    fs::remove_file(path)?;
    Ok(())
}

pub(crate) fn local_ip() -> Result<Ipv4Addr> {
    let socket = UdpSocket::bind("0.0.0.0:0")?;
    // Select the outgoing interface. No datagram is sent.
    socket.connect("192.0.2.1:80")?;
    if let std::net::IpAddr::V4(ip) = socket.local_addr()?.ip() {
        if ip.is_private() {
            return Ok(ip);
        }
    }
    bail!("Conecte o computador a uma rede local privada.")
}
pub fn run(root: &Path, c: &mut Connection, p: &Value) -> Result<Value> {
    let op = required(p, "op")?;
    if matches!(op, "export" | "import") {
        let path = Path::new(required(p, "path")?);
        ensure!(
            path.extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("nagi")),
            "Escolha um arquivo .nagi"
        );
        return if op == "export" {
            bundle::write(root, c, p, path)
        } else {
            bundle::read(root, c, path, false)
        };
    }
    if op == "status" || op == "cancel" {
        let id = required(p, "id")?;
        let current = status(id, None).context("Transferência encerrada.")?;
        if op == "cancel" && current["state"] == "waiting" {
            status(id, Some(json!({"state":"cancelled"})));
        }
        return Ok(current);
    }
    ensure!(op == "send" || op == "receive", "Ação desconhecida");
    let ip = if cfg!(test) && p["loopback"] == true {
        Ipv4Addr::LOCALHOST
    } else {
        local_ip()?
    };
    let dir = root.join("transfer");
    fs::create_dir_all(&dir)?;
    let id = Uuid::new_v4().simple().to_string();
    let tmp = dir.join(format!("{id}.nagi"));
    let send = op == "send";
    let stats = if send {
        bundle::write(root, c, p, &tmp)?
    } else {
        Value::Null
    };
    let code = Uuid::new_v4().simple().to_string()[..10].to_owned();
    let cert = rcgen::generate_simple_self_signed(vec![ip.to_string()])?;
    let pin = format!("{:x}", Sha256::digest(cert.cert.der().as_ref()))[..16].to_owned();
    let mut config =
        ServerConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .with_safe_default_protocol_versions()?
            .with_no_client_auth()
            .with_single_cert(
                vec![cert.cert.der().clone()],
                PrivatePkcs8KeyDer::from(cert.signing_key.serialize_der()).into(),
            )?;
    config.alpn_protocols = vec![RESUME.to_vec()];
    let listener = TcpListener::bind((ip, 0))?;
    listener.set_nonblocking(true)?;
    let info = json!({"address":listener.local_addr()?.to_string(),"code":format!("{pin}-{code}"),"id":id,"state":"waiting","stats":stats});
    *CURRENT.lock().unwrap() = Some((id.clone(), json!({"state":"waiting"})));
    let owned = root.to_owned();
    thread::spawn(move || {
        let res = (|| -> Result<Value> {
            let config = Arc::new(config);
            let start = Instant::now();
            let mut tries = 0;
            loop {
                ensure!(
                    start.elapsed() < Duration::from_secs(300) && tries < 6,
                    "Código expirado. Crie outra conexão."
                );
                if status(&id, None).is_none_or(|v| v["state"] != "waiting") {
                    bail!("Envio cancelado.")
                }
                let (sock, _) = match listener.accept() {
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(150));
                        continue;
                    }
                    other => other?,
                };
                tries += 1;
                // On Windows an accepted socket inherits the nonblocking listener mode.
                sock.set_nonblocking(false)?;
                sock.set_read_timeout(Some(Duration::from_secs(12)))?;
                sock.set_write_timeout(Some(Duration::from_secs(60)))?;
                let mut tls = StreamOwned::new(ServerConnection::new(config.clone())?, sock);
                let mut key = [0u8; 10];
                let received = tls.read_exact(&mut key);
                #[cfg(test)]
                if let Err(e) = &received {
                    eprintln!("Pairing: {e}");
                }
                if received.is_err() || key != code.as_bytes() {
                    continue;
                }
                ensure!(
                    status(&id, None).is_some_and(|v| v["state"] == "waiting"),
                    "Operação cancelada."
                );
                status(&id, Some(json!({"state":"moving"})));
                tls.sock.set_read_timeout(Some(Duration::from_secs(900)))?;
                let resume = tls.conn.alpn_protocol() == Some(RESUME);
                if send {
                    let mut file = File::open(&tmp)?;
                    tls.write_all(&file.metadata()?.len().to_be_bytes())?;
                    if resume {
                        tls.flush()?;
                        send_offset(&mut tls, &mut file)?;
                    }
                    std::io::copy(&mut file, &mut tls)?;
                    tls.flush()?;
                    let mut ok = [0];
                    tls.read_exact(&mut ok)?;
                    ensure!(ok[0] == 1, "O aparelho não confirmou o recebimento.");
                    return Ok(stats);
                }
                tls.write_all(&0u64.to_be_bytes())?;
                tls.flush()?;
                let mut len = [0; 8];
                tls.read_exact(&mut len)?;
                let size = u64::from_be_bytes(len);
                ensure!(
                    (1..=(64u64<<30)).contains(&size),
                    "Tamanho de envio inválido."
                );
                let _lock = RECEIVING.try_lock().map_err(|_| anyhow::anyhow!("Outra transferência está em andamento."))?;
                let partial = dir.join("incoming.part");
                let mut file = if resume {
                    File::options().create(true).read(true).write(true).truncate(false).open(&partial)?
                } else { File::create_new(&tmp)? };
                let remaining = if resume { size - receive_offset(&mut tls, &mut file, size)? } else { size };
                ensure!(
                    std::io::copy(&mut (&mut tls).take(remaining), &mut file)? == remaining,
                    "Transferência interrompida"
                );
                file.sync_all()?;
                drop(file);
                if resume { fs::rename(&partial, &tmp)?; }
                let result = bundle::read(&owned, &mut data::open(&owned)?, &tmp, true)?;
                tls.write_all(&[1])?;
                tls.flush()?;
                return Ok(result);
            }
        })();
        let _ = fs::remove_file(tmp);
        let value = match res {
            Ok(stats) => json!({"state":"done","stats":stats}),
            Err(e) => json!({"state":"error","error":e.to_string()}),
        };
        status(&id, Some(value));
    });
    Ok(info)
}
