//! Dedicated short-lived companion. Only the current subtitle crosses the LAN.
use super::{required, text};
use anyhow::{Context, Result, ensure};
use rustls::{ServerConfig, ServerConnection, StreamOwned, pki_types::PrivatePkcs8KeyDer};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    net::{IpAddr, TcpListener, TcpStream},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
use uuid::Uuid;

static ACTIVE: Mutex<Option<Session>> = Mutex::new(None);
struct Session {
    id: String,
    secret: String,
    client: String,
    address: String,
    approved: bool,
    born: Instant,
    desktop: Instant,
    phone: Instant,
    closed: bool,
    last: u64,
    pending: Option<(u64, String)>,
    line: String,
    stamp: u64,
    frame: u64,
}
impl Session {
    fn new() -> Self {
        let now = Instant::now();
        Self {
            id: Uuid::new_v4().simple().to_string(),
            secret: Uuid::new_v4().simple().to_string()[..20].into(),
            client: String::new(),
            address: String::new(),
            approved: false,
            born: now,
            desktop: now,
            phone: now,
            closed: false,
            last: 0,
            pending: None,
            line: String::new(),
            stamp: 0,
            frame: 0,
        }
    }
    fn alive(&self) -> bool {
        !self.closed
            && self.desktop.elapsed().as_secs() < 15
            && self.born.elapsed().as_secs() < if self.approved { 5400 } else { 120 }
            && (self.client.is_empty() || self.phone.elapsed().as_secs() < 25)
    }
    fn request(&mut self, peer: IpAddr, input: &str) -> Result<Value> {
        ensure!(
            self.alive() && matches!(peer,IpAddr::V4(a) if a.is_private()),
            "Rede indisponível"
        );
        let fields: Vec<_> = input.trim().split('|').collect();
        ensure!(
            fields.len() == 5
                && fields[0] == self.secret
                && fields[1].len() == 32
                && fields[1].bytes().all(|c| c.is_ascii_hexdigit()),
            "Código inválido"
        );
        let seq = fields[2].parse::<u64>()?;
        let frame = fields[4].parse::<u64>()?;
        let action = fields[3];
        if self.client.is_empty() && action == "poll" {
            self.client = fields[1].to_owned();
            self.address = peer.to_string();
        }
        ensure!(
            self.client == fields[1] && self.address == peer.to_string(),
            "Outro aparelho"
        );
        self.phone = Instant::now();
        if action == "stop" {
            self.closed = true;
            return Ok(json!({"state":"end"}));
        }
        if !self.approved {
            return Ok(json!({"state":"pending"}));
        }
        ensure!(
            matches!(action, "poll" | "previous"),
            "Comando inválido"
        );
        if action != "poll" && seq > self.last && self.pending.is_none() {
            ensure!(seq == self.last + 1, "Pedido fora de ordem");
            self.last = seq;
            if frame > 0 && frame <= self.frame && self.frame - frame <= 4 {
                self.frame = frame;
                self.pending = Some((seq, action.to_owned()))
            }
        }
        Ok(
            json!({"state":"active","line":self.line,"ms":self.stamp,"frame":self.frame,
            "accepted":self.pending.as_ref().map(|_|self.last.saturating_sub(1)).unwrap_or(self.last)}),
        )
    }
    fn update(&mut self, p: &Value) -> Value {
        self.desktop = Instant::now();
        if p["op"] == "approve" && !self.client.is_empty() && text(p, "peer") == self.address {
            self.approved = true;
        }
        if self.pending.as_ref().is_some_and(|(n, _)| p["ack"] == *n) {
            self.pending = None;
        }
        // Freeze the referenced line until the desktop consumes a command.
        if self.pending.is_none() {
            self.line = text(p, "line").chars().take(700).collect();
            self.stamp = p["ms"].as_u64().unwrap_or_default();
            self.frame = p["frame"].as_u64().unwrap_or_default();
        }
        json!({"peer":self.address,"active":self.approved,"command":self.pending,"frame":self.frame})
    }
}
fn access<T>(id: &str, f: impl FnOnce(&mut Session) -> Result<T>) -> Result<T> {
    let mut guard = ACTIVE
        .lock()
        .map_err(|_| anyhow::anyhow!("Sessão indisponível"))?;
    f(guard
        .as_mut()
        .filter(|s| s.id == id && s.alive())
        .context("Pareamento encerrado.")?)
}
fn setup_client(sock: &TcpStream) -> Result<()> {
    // Accepted sockets inherit the nonblocking listener mode on Windows.
    // The TLS handshake and framed reads must wait for the peer's next record.
    sock.set_nonblocking(false)?;
    sock.set_read_timeout(Some(Duration::from_secs(3)))?;
    sock.set_write_timeout(Some(Duration::from_secs(3)))?;
    Ok(())
}

#[test]
fn companion_waits_for_a_delayed_client_record() -> Result<()> {
    let server = TcpListener::bind(("127.0.0.1", 0))?;
    let mut client = TcpStream::connect(server.local_addr()?)?;
    let (mut incoming, _) = server.accept()?;
    incoming.set_nonblocking(true)?;
    setup_client(&incoming)?;
    let sender = thread::spawn(move || {
        thread::sleep(Duration::from_millis(60));
        client.write_all(&[42])
    });
    let result = read_byte(&mut incoming);
    sender.join().unwrap()?;
    assert_eq!(result?, 42);
    Ok(())
}

fn serve(sock: TcpStream, config: Arc<ServerConfig>, id: &str) -> Result<()> {
    let ip = sock.peer_addr()?.ip();
    ensure!(
        matches!(ip,IpAddr::V4(a) if a.is_private()),
        "Use a rede local"
    );
    setup_client(&sock)?;
    let mut s = StreamOwned::new(ServerConnection::new(config)?, sock);
    loop {
        let mut buf = [0u8; 128];
        let size = usize::from(read_byte(&mut s)?);
        ensure!(size <= buf.len(), "Pedido longo");
        s.read_exact(&mut buf[..size])?;
        let response = access(id, |x| x.request(ip, std::str::from_utf8(&buf[..size])?))?;
        let data = serde_json::to_vec(&response)?;
        s.write_all(&(data.len() as u32).to_be_bytes())?;
        s.write_all(&data)?;
        s.flush()?;
        if response["state"] == "end" {
            return Ok(());
        }
    }
}
fn read_byte(r: &mut impl Read) -> Result<u8> {
    let mut b = [0u8];
    r.read_exact(&mut b)?;
    Ok(b[0])
}

pub fn run(p: &Value) -> Result<Value> {
    let op = required(p, "op")?;
    if op != "start" {
        ensure!(
            matches!(op, "stop" | "tick" | "approve"),
            "Operação inválida"
        );
        return access(required(p, "id")?, |s| {
            if op == "stop" {
                s.closed = true;
                return Ok(Value::Null);
            }
            Ok(s.update(p))
        });
    }
    let ip = super::handoff::local_ip()?;
    let server = TcpListener::bind((ip, 0))?;
    server.set_nonblocking(true)?;
    let cert = rcgen::generate_simple_self_signed(vec![ip.to_string()])?;
    let digest = format!("{:x}", Sha256::digest(cert.cert.der().as_ref()));
    let config = Arc::new(
        ServerConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .with_safe_default_protocol_versions()?
            .with_no_client_auth()
            .with_single_cert(
                vec![cert.cert.der().clone()],
                PrivatePkcs8KeyDer::from(cert.signing_key.serialize_der()).into(),
            )?,
    );
    let session = Session::new();
    let id = session.id.clone();
    let info = json!({"id":id,"code":format!("{}:{}-{}",server.local_addr()?,&digest[..24],session.secret)});
    *ACTIVE.lock().unwrap() = Some(session);
    thread::spawn(move || {
        while access(&id, |_| Ok(())).is_ok() {
            match server.accept() {
                Ok((s, _)) => {
                    let _ = serve(s, config.clone(), &id);
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(120))
                }
                Err(_) => break,
            }
        }
        if let Ok(mut g) = ACTIVE.lock() {
            if g.as_ref().is_some_and(|s| s.id == id) {
                *g = None
            }
        }
    });
    Ok(info)
}
#[test]
fn companion_needs_consent_private_peer_and_a_live_frame() {
    let mut s = Session::new();
    let peer = "192.168.1.9".parse().unwrap();
    let header = format!("{}|{}|1|", s.secret, "a".repeat(32));
    let poll = format!("{header}poll|0");
    let previous = format!("{header}previous|3");
    assert!(s.request("203.0.113.1".parse().unwrap(), &poll).is_err());
    assert!(s.request(peer, "no").is_err());
    s.request(peer, &poll).unwrap();
    assert_eq!(s.request(peer, &previous).unwrap(), json!({"state":"pending"}));
    assert!(s.pending.is_none());
    s.update(&json!({"op":"approve","peer":"192.168.1.9","frame":3,"line":"日本"}));
    assert!(s.request(peer, &format!("{header}save|3")).is_err());
    assert_eq!(s.request(peer, &previous).unwrap()["line"], "日本");
    assert_eq!(s.update(&json!({"frame":4}))["command"], json!([1, "previous"]));
    s.update(&json!({"ack":1,"frame":8}));
    s.request(peer, &previous).unwrap();
    assert!(s.pending.is_none());
    s.request(peer, &format!("{header}previous|3").replace("|1|", "|2|"))
        .unwrap();
    assert!(s.pending.is_none());
    s.request(peer, &format!("{header}previous|6").replace("|1|", "|3|"))
        .unwrap();
    let frozen = s.update(&json!({"frame":9}));
    assert_eq!(frozen["frame"], 6);
    assert_eq!(frozen["command"], json!([3, "previous"]));
    s.phone -= Duration::from_secs(26);
    assert!(s.request(peer, &poll).is_err());
}
