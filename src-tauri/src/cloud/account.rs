use super::*;
use base64::{Engine,engine::general_purpose::URL_SAFE_NO_PAD};
use std::{net::TcpListener,time::{Duration,Instant},io::BufRead};
use url::Url;
const MS:&str="https://login.microsoftonline.com/common/oauth2/v2.0/";
const GOOGLE:&str="https://oauth2.googleapis.com/token";

#[cfg(windows)]
pub(crate) fn protect(bytes:&[u8],encrypt:bool)->Result<Vec<u8>>{
    use windows_sys::Win32::{Security::Cryptography::*,Foundation::LocalFree};
    let input=CRYPT_INTEGER_BLOB{cbData:bytes.len().try_into()?,pbData:bytes.as_ptr().cast_mut()};
    let mut output=CRYPT_INTEGER_BLOB::default();
    // DPAPI uses the current Windows user's credentials. The returned allocation belongs to LocalFree.
    unsafe{
        let ok=if encrypt{CryptProtectData(&input,std::ptr::null(),std::ptr::null(),std::ptr::null(),std::ptr::null(),CRYPTPROTECT_UI_FORBIDDEN,&mut output)}
          else{CryptUnprotectData(&input,std::ptr::null_mut(),std::ptr::null(),std::ptr::null(),std::ptr::null(),CRYPTPROTECT_UI_FORBIDDEN,&mut output)};
        ensure!(ok!=0,"Não foi possível acessar a credencial do Windows.");
        let result=std::slice::from_raw_parts(output.pbData,output.cbData as usize).to_vec();
        LocalFree(output.pbData.cast());
        Ok(result)
    }
}
#[cfg(not(windows))]
pub(crate) fn protect(_: &[u8],_:bool)->Result<Vec<u8>>{bail!("O cofre da conta requer Windows.")}
fn read(root:&Path)->Result<Value>{
    let path=root.join("drive-account.dat");
    if !path.try_exists()? {return Ok(json!({}));}
    Ok(serde_json::from_slice(&protect(&read_small(&path,128<<10)?,false)?)?)
}
const GOOGLE_DESKTOP:&str="931617356501-tgg3rpfeb3hj6ec822i6lso8m3lra913.apps.googleusercontent.com";
fn configured(c:&Value)->bool {
    text(c,"client_id").ends_with(".apps.googleusercontent.com") && !text(c,"client_secret").trim().is_empty()
}
fn clients(root:&Path)->Result<Value>{
    let file=root.join("oauth-client.json");
    let mut v:Value=if file.try_exists()?{serde_json::from_slice(&read_small(&file,64<<10)?)?}else{json!({})};
    if v.get("microsoft").is_none(){v["microsoft"]=json!("8fa9e84d-fb14-4919-b1eb-f9922402c357");}
    if let Some(id)=option_env!("NAGI_MICROSOFT_CLIENT_ID"){v["microsoft"]=json!(id);}
    // Keep the ID and the native client parameter together. Never combine two registrations.
    if let Some(secret)=option_env!("NAGI_GOOGLE_CLIENT_SECRET").map(str::trim).filter(|s|!s.is_empty()) {
        let id=option_env!("NAGI_GOOGLE_CLIENT_ID").unwrap_or(GOOGLE_DESKTOP);
        if !configured(&v["installed"]) || text(&v["installed"],"client_id")==id {
            v["installed"]=json!({"client_id":id,"client_secret":secret});
        }
    }
    Ok(v)
}
pub(super) fn status(root:&Path)->Result<Value>{
    let c=clients(root)?;let state=read(root)?;
    Ok(json!({"provider":state["provider"],"device":state["device"],
    "google":configured(&c["installed"]),
    "microsoft":Uuid::parse_str(text(&c,"microsoft")).is_ok()}))
}
fn agent()->ureq::Agent{
    ureq::Agent::config_builder().https_only(true).max_redirects(0).http_status_as_error(false)
      .timeout_global(Some(Duration::from_secs(90))).build().into()
}
fn grant(root:&Path,mut state:Value,params:&[(&str,&str)])->Result<Value>{
    let c=clients(root)?;
    let g=state["provider"]=="google";
    let client=if g{required(&c["installed"],"client_id")?}else{required(&c,"microsoft")?};
    let mut form=params.to_vec();
    form.push(("client_id",client));
    if g && let Some(s)=c["installed"]["client_secret"].as_str(){form.push(("client_secret",s));}
    let url=if g{GOOGLE.to_owned()}else{format!("{MS}token")};
    let mut r=agent().post(url).send_form(form)?;
    ensure!(r.status().is_success(),"A autorização expirou ou não foi aceita. Entre novamente.");
    let data:Value=r.body_mut().read_json()?;
    state["token"]=json!(required(&data,"access_token")?);
    if let Some(t)=data["refresh_token"].as_str(){state["refresh"]=json!(t);}
    required(&state,"refresh").context("Autorize o acesso offline para sincronizar.")?;
    state["expiry"]=json!(stamp()+1000*(data["expires_in"].as_i64().unwrap_or(3600)-90));
    let bytes=protect(&serde_json::to_vec(&state)?,true)?;
    atomic(&root.join("drive-account.dat"),|f|Ok(f.write_all(&bytes)?))?;
    Ok(state)
}
pub(super) fn login(root:&Path,provider:&str)->Result<Value>{
    let info=status(root)?;
    ensure!(info["provider"].is_null(),"Desconecte a conta atual antes de trocar.");
    ensure!(matches!(provider,"google"|"microsoft")&&info[provider]==true,"O registro do aplicativo ainda não está configurado.");
    let g=provider=="google";
    let c=clients(root)?;
    let client=if g{required(&c["installed"],"client_id")?}else{required(&c,"microsoft")?};
    let listener=TcpListener::bind("127.0.0.1:0")?;
    let redirect=format!("http://{}:{}/",if g{"127.0.0.1"}else{"localhost"},listener.local_addr()?.port());
    let verifier=format!("{}{}",Uuid::new_v4().simple(),Uuid::new_v4().simple());
    let challenge=URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let csrf=Uuid::new_v4().to_string();
    let mut url=if g{Url::parse("https://accounts.google.com/o/oauth2/v2/auth")?}else{Url::parse(&format!("{MS}authorize"))?};
    url.query_pairs_mut().extend_pairs([("client_id",client),("redirect_uri",&redirect),("response_type","code"),
        ("scope",if g{"https://www.googleapis.com/auth/drive.appdata"}else{"offline_access https://graph.microsoft.com/Files.ReadWrite.AppFolder"}),
        ("state",&csrf),("code_challenge",&challenge),("code_challenge_method","S256")]);
    if g{url.query_pairs_mut().extend_pairs([("access_type","offline"),("prompt","consent")]);}
    std::process::Command::new("rundll32.exe").args(["url.dll,FileProtocolHandler",url.as_str()]).spawn()?;
    listener.set_nonblocking(true)?;
    let start=Instant::now();
    while start.elapsed()<Duration::from_secs(180){
        let Ok((mut stream,_))=listener.accept()else{std::thread::sleep(Duration::from_millis(100));continue};
        stream.set_read_timeout(Some(Duration::from_secs(2)))?;
        let mut line=String::new();
        if std::io::BufReader::new((&stream).take(16384)).read_line(&mut line).is_err(){continue}
        let Some(path)=line.strip_prefix("GET /?").and_then(|x|x.split(' ').next())else{continue};
        let params=url::form_urlencoded::parse(path.as_bytes()).into_owned().collect::<BTreeMap<_,_>>();
        if params.get("state")!=Some(&csrf){continue}
        let _=stream.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nVolte para a Nagi para conferir o acesso.");
        let code=params.get("code").context("Autorização cancelada.")?;
        grant(root,json!({"device":Uuid::new_v4().to_string(),"provider":provider}),&[("grant_type","authorization_code"),("code",code),("redirect_uri",&redirect),("code_verifier",&verifier)])?;
        return status(root)
    }
    bail!("O login expirou. Tente novamente.")
}
pub(super) fn http(root:&Path,p:&Value)->Result<Value>{
    let mut state=read(root)?;
    let provider=required(&state,"provider")?.to_owned();
    ensure!(provider==text(p,"provider"),"A conta mudou. Tente novamente.");
    let google=provider=="google";
    let path=required(p,"path")?;
    ensure!(!path.contains("..")&&!path.contains('\\') && if google {path.starts_with("/drive/v3/files")||path.starts_with("/upload/drive/v3/files")}else{path.starts_with("/v1.0/me/drive/")},"Destino inválido.");
    let url=format!("{}{path}",if google{"https://www.googleapis.com"}else{"https://graph.microsoft.com"});
    if state["expiry"].as_i64().unwrap_or(0)<stamp(){
        let refresh=required(&state,"refresh")?.to_owned();
        state=grant(root,state,&[("grant_type","refresh_token"),("refresh_token",&refresh)])?;
    }
    let auth=format!("Bearer {}",required(&state,"token")?);
    let a=agent();
    let mut r=match required(p,"method")?{
        "GET"=>{
            let response=a.get(&url).header("Authorization",auth).call()?;
            if response.status().as_u16()==302&&!google {
                let location=Url::parse(response.headers().get("location").context("Download ausente.")?.to_str()?)?;
                ensure!(location.scheme()=="https"&&location.username().is_empty(),"Link inválido.");
                a.get(location.as_str()).call()?
            }else{response}
        }
        method=>{
            let builder=match method{
                "POST"=>a.post(&url),"PATCH"=>a.patch(&url),"PUT"=>a.put(&url),_=>bail!("Método inválido.")
            }.header("Authorization",auth);
            if p["source"].is_object(){
                let bytes=online::source(root,&p["source"])?;
                builder.content_type("application/octet-stream").send(bytes.as_slice())?
            }else{builder.send_json(&p["json"])?}
        }
    };
    ensure!(r.status().is_success(),"O provedor respondeu {}. Confira o acesso à conta.",r.status().as_u16());
    if p["target"].is_object(){
        let bytes=r.body_mut().with_config().limit(4<<20).read_to_vec()?;
        online::write(root,&p["target"],&bytes)?;
        Ok(json!(true))
    }else{Ok(r.body_mut().with_config().limit(32<<20).read_json()?)}
}

#[cfg(test)]
#[test]
fn desktop_google_requires_a_complete_pair() {
    assert!(!configured(&json!({"client_id":GOOGLE_DESKTOP})));
    assert!(!configured(&json!({"client_id":GOOGLE_DESKTOP, "client_secret":" "})));
    assert!(configured(&json!({"client_id":GOOGLE_DESKTOP,"client_secret":"test-only"})));
    if option_env!("NAGI_GOOGLE_CLIENT_SECRET").is_some() {
        let clean=std::env::temp_dir().join(Uuid::new_v4().to_string());
        assert!(configured(&clients(&clean).unwrap()["installed"]));
    }
}
