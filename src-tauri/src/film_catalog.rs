use super::*;
use std::{fs, io::Write, time::Duration};
use url::Url;

fn token(raw: &str) -> Result<&str> {
    let raw = raw.trim();
    let s = raw.strip_prefix("Bearer ").unwrap_or(raw).trim();
    ensure!(
        (24..=8192).contains(&s.len())
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-._~+/=".contains(&b)),
        "Cole o API Read Access Token do TMDB."
    );
    Ok(s)
}
pub(super) fn credential(root: &Path) -> Result<Option<String>> {
    let file = root.join("tmdb-account.dat");
    if file.try_exists()? {
        ensure!(file.metadata()?.len() < 65536, "Credencial inválida.");
        let value = String::from_utf8(cloud::protect(&fs::read(file)?, false)?)?;
        return Ok(Some(token(&value)?.to_owned()));
    }
    for name in ["TMDB_READ_TOKEN", "TMDB_TOKEN"] {
        if let Ok(raw) = std::env::var(name) {
            if !raw.trim().is_empty() {
                return Ok(Some(token(&raw)?.to_owned()));
            }
        }
    }
    Ok(None)
}
fn client() -> ureq::Agent {
    ureq::Agent::config_builder()
        .https_only(true)
        .max_redirects(0)
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(15)))
        .build()
        .into()
}
pub(super) fn request(path: &str, params: &[(&str, &str)], key: &str) -> Result<Value> {
    let mut url = Url::parse(&format!("https://api.themoviedb.org/3/{path}"))?;
    if !params.is_empty() {
        url.query_pairs_mut().extend_pairs(params);
    }
    let mut r = client()
        .get(url.as_str())
        .header("Authorization", format!("Bearer {key}"))
        .call()
        .map_err(|_| anyhow::anyhow!("Não foi possível acessar o TMDB. Confira sua conexão."))?;
    match r.status().as_u16() {
        200 => Ok(r.body_mut().with_config().limit(4 << 20).read_json()?),
        401 | 403 => bail!(
            "O TMDB recusou o token. Confira o API Read Access Token em Ajustes → Identificação."
        ),
        429 => bail!("Limite de consultas do TMDB atingido. Aguarde um momento."),
        _ => bail!("O TMDB não respondeu. Tente novamente mais tarde."),
    }
}
pub fn settings(root: &Path, p: &Value) -> Result<Value> {
    let file = root.join("tmdb-account.dat");
    match required(p, "op")? {
        "save" => {
            let key = token(required(p, "token")?)?;
            let doc = request("authentication", &[], key)?;
            ensure!(doc["success"] == true, "Token não confirmado pelo TMDB.");
            let bytes = cloud::protect(key.as_bytes(), true)?;
            cloud::atomic(&file, |out| Ok(out.write_all(&bytes)?))?;
        }
        "remove" => {
            if file.try_exists()? {
                fs::remove_file(&file)?
            }
        }
        "open" => {
            std::process::Command::new("rundll32.exe")
                .args([
                    "url.dll,FileProtocolHandler",
                    "https://www.themoviedb.org/settings/api",
                ])
                .spawn()?;
        }
        "status" => (),
        _ => bail!("Operação inválida."),
    }
    Ok(json!({"saved":file.try_exists()?, "configured":credential(root).ok().flatten().is_some()}))
}

fn imdb(query: &str) -> Option<&str> {
    let id = query
        .strip_prefix("https://www.imdb.com/title/")
        .or_else(|| query.strip_prefix("https://imdb.com/title/"))
        .map(|path| path.split(['/', '?', '#']).next().unwrap_or(""))
        .unwrap_or(query);
    let digits = id.strip_prefix("tt")?;
    ((7..=10).contains(&digits.len()) && digits.bytes().all(|b| b.is_ascii_digit())).then_some(id)
}
fn external_results(doc: Value) -> Value {
    let mut results = vec![];
    for (field, kind) in [("movie_results", "movie"), ("tv_results", "tv")] {
        if let Some(items) = doc[field].as_array() {
            for mut item in items.iter().filter(|v| v.is_object()).cloned() {
                item["media_type"] = json!(kind);
                results.push(item);
            }
        }
    }
    json!({"results":results})
}
pub fn tmdb(root: &Path, q: &str) -> Result<Value> {
    let key = credential(root)?
        .context("Conecte o TMDB em Ajustes → Identificação ou use o TVmaze para séries.")?;
    if let Some(id) = imdb(q) {
        return Ok(external_results(request(
            &format!("find/{id}"),
            &[("external_source", "imdb_id"), ("language", "pt-BR")],
            &key,
        )?));
    }
    request(
        "search/multi",
        &[
            ("query", q),
            ("language", "pt-BR"),
            ("include_adult", "false"),
        ],
        &key,
    )
}

fn tv_items(shows: Vec<&Value>) -> Value {
    let mut results = vec![];
    for show in shows {
        let Some(id) = show["id"].as_u64() else {
            continue;
        };
        let title = text(show, "name");
        if title.trim().is_empty() {
            continue;
        }
        let cover = show["image"]["medium"]
            .as_str()
            .filter(|s| s.starts_with("https://static.tvmaze.com/"));
        let synopsis = regex::Regex::new("<[^>]*>")
            .unwrap()
            .replace_all(text(show, "summary"), "");
        results.push(json!({"key":format!("tvmaze:{id}"),"provider":"TVmaze","kind":"Série",
            "title":title,"year":text(show,"premiered").get(..4),"format":show["type"],"imdb":show["externals"]["imdb"],
            "cover":cover,"genres":show["genres"],"score":show["rating"]["average"],"synopsis":synopsis}));
    }
    json!(results)
}

pub fn tvmaze(q: &str) -> Result<Value> {
    if let Some(id) = imdb(q) {
        // The lookup endpoint redirects to /shows/<id>. Rebuild the URL from
        // the numeric identifier rather than following arbitrary locations.
        let r = client()
            .get(&format!("https://api.tvmaze.com/lookup/shows?imdb={id}"))
            .call()?;
        if r.status().as_u16() == 404 {
            return Ok(json!([]));
        }
        let target = r
            .headers()
            .get("location")
            .context("Série indisponível.")?
            .to_str()?;
        let show: u64 = target
            .strip_prefix("https://api.tvmaze.com/shows/")
            .context("Série indisponível.")?
            .parse()?;
        let doc = serde_json::from_slice(&catalog::fetch(
            &format!("https://api.tvmaze.com/shows/{show}"),
            None,
        )?)?;
        return Ok(tv_items(vec![&doc]));
    }
    let mut url = Url::parse("https://api.tvmaze.com/search/shows")?;
    url.query_pairs_mut().append_pair("q", q);
    let rows: Vec<Value> = serde_json::from_slice(&catalog::fetch(url.as_str(), None)?)?;
    Ok(tv_items(rows.iter().map(|r| &r["show"]).collect()))
}

#[test]
fn validates_catalog_credentials_and_external_ids() {
    assert!(token("x\r\nAuthorization: xyz").is_err());
    assert!(token("Bearer invalid").is_err());
    assert_eq!(
        imdb("https://www.imdb.com/title/tt1234567/?ref_=abc"),
        Some("tt1234567")
    );
    assert_eq!(imdb("tt1234567&extra"), None);
    let results = external_results(json!({"movie_results":[{"id":1}],"tv_results":[{"id":2}]}));
    assert_eq!(results["results"][1]["media_type"], "tv");
    let row = json!({"id":3,"name":"作品","image":{"medium":"https://unknown.org/a.jpg"},"summary":"<p>例</p>"});
    let data = tv_items(vec![&row]);
    assert_eq!(data[0]["synopsis"], "例");
    assert_eq!(data[0]["cover"], Value::Null);
}

#[test]
#[ignore = "Requer conexão ao TVmaze"]
fn live_tvmaze_search_and_lookup() -> Result<()> {
    let series = tvmaze("tt0944947")?;
    assert_eq!(series[0]["imdb"], "tt0944947");
    let by_name = tvmaze(text(&series[0], "title"))?;
    assert!(
        by_name
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s["key"] == series[0]["key"])
    );
    Ok(())
}
