//! User-initiated, one-use transfer. One temporary TLS server, one operation, no file API.
use super::*;
use rustls::{ServerConfig, ServerConnection, StreamOwned, pki_types::PrivatePkcs8KeyDer};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Write},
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
fn local_ip() -> Result<Ipv4Addr> {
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
    let config =
        ServerConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .with_safe_default_protocol_versions()?
            .with_no_client_auth()
            .with_single_cert(
                vec![cert.cert.der().clone()],
                PrivatePkcs8KeyDer::from(cert.signing_key.serialize_der()).into(),
            )?;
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
                if send {
                    let mut file = File::open(&tmp)?;
                    tls.write_all(&file.metadata()?.len().to_be_bytes())?;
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
                let mut file = File::create_new(&tmp)?;
                ensure!(
                    std::io::copy(&mut (&mut tls).take(size), &mut file)? == size,
                    "Transferência interrompida"
                );
                drop(file);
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
