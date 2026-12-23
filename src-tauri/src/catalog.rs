use super::*;
use std::io::Write;
use std::process::Stdio;
use tauri::Url;

// Fixed public endpoints. Background searches use the title and media type, never a path or the file.
pub(super) fn fetch(url: &str, post: Option<Value>) -> Result<Vec<u8>> {
    request_bytes(url, post, None)
}
pub(super) fn request_bytes(
    url: &str,
    post: Option<Value>,
    header: Option<String>,
) -> Result<Vec<u8>> {
    let mut child = media::cmd(if cfg!(windows) { "curl.exe" } else { "curl" });
    child.args([
        "-q",
        "--silent",
        "--show-error",
        "--fail",
        "--max-time",
        "18",
        "--connect-timeout",
        "7",
        "--max-filesize",
        "4000000",
        "--proto",
        "=https",
        "--user-agent",
        "Nagi-Personal/0.2",
        "--globoff",
    ]);
    // AniSkip returns a JSON result with HTTP 404 for episodes without marks.
    if url.starts_with("https://api.aniskip.com/v2/skip-times/") {
        child.arg("--no-fail");
    }
    let mut auth = header;
    if auth.is_some() {
        ensure!(
            url.starts_with("https://jimaku.cc/api/entries/") && post.is_none(),
            "Destino inválido"
        );
        child.args(["--header", "@-"]).stdin(Stdio::piped());
    }
    if url.starts_with("https://api.themoviedb.org/3/") {
        let token = std::env::var("TMDB_READ_TOKEN")
            .or_else(|_| std::env::var("TMDB_TOKEN"))
            .context("Para usar o TMDB, defina TMDB_READ_TOKEN no Windows e reabra o Nagi.")?;
        ensure!(
            !token.trim().is_empty() && !token.contains(['\r', '\n']),
            "Token do TMDB inválido"
        );
        // Read the header on stdin so the credential never appears in the process list.
        child.args(["--header", "@-"]).stdin(Stdio::piped());
        auth = Some(format!("Authorization: Bearer {}\n", token.trim()));
    }
    if post.is_some() {
        child
            .args([
                "-H",
                "Content-Type: application/json",
                "--data-binary",
                "@-",
            ])
            .stdin(Stdio::piped());
    }
    child
        .arg("--url")
        .arg(url)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut process = child
        .spawn()
        .context("O curl do sistema está indisponível")?;
    if let Some(h) = auth {
        process
            .stdin
            .take()
            .context("Entrada ausente")?
            .write_all(h.as_bytes())?;
    }
    if let Some(body) = post {
        process
            .stdin
            .take()
            .context("Sem entrada")?
            .write_all(body.to_string().as_bytes())?
    }
    let output = process.wait_with_output()?;
    ensure!(
        output.status.success(),
        "A fonte não respondeu. Aguarde um momento ou selecione outra fonte."
    );
    Ok(output.stdout)
}

pub fn identify(
    root: &Path,
    c: &mut Connection,
    p: &Value,
    app: Option<&tauri::AppHandle>,
) -> Result<Value> {
    let work = required(p, "work")?;
    let (file, k, _) = data::work(c, work)?;
    let path = Path::new(&file);
    let op = required(p, "op")?;
    if matches!(op, "rename" | "probe" | "bookCover") {
        ensure!(path.is_file(), "A obra não está disponível");
    }
    match op {
        "rename" => {
            let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            ensure!(
                tx.prepare("SELECT 1 FROM media_origins WHERE work=?")?
                    .exists([work])?,
                "A obra não tem uma cópia gerenciada pelo Nagi."
            );
            library::managed::finish_title(tx, work, required(p, "copyTitle")?)?;
        }
        "bookCover" => return Ok(json!(epub_cover(root, path)?)),
        "probe" => {
            if let Some(a) = app {
                a.asset_protocol_scope().allow_file(path)?
            }
            return Ok(if k == "Escuta" || k == "Vídeo" {
                library::chapters::tags(path)
            } else {
                json!({})
            });
        }
        "search" => {
            ensure!(
                c.prepare("SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key='identifyOnline' AND value='no')")?
                    .exists([])?,
                "Buscas automáticas desativadas."
            );
            let cache = format!("3:{}:{}", required(p, "provider")?, required(p, "query")?);
            let old = rows(
                c,
                "SELECT matches FROM title_cache WHERE query=? AND updated>?",
                params![cache, stamp() - 86400000 * 7],
            )?;
            if let Some(result) = old[0]["matches"].as_str() {
                return Ok(serde_json::from_str(result)?);
            }
            let found = search(p)?;
            c.execute(
                "INSERT OR REPLACE INTO title_cache VALUES(?,?,?)",
                params![cache, found.to_string(), stamp()],
            )?;
            return Ok(found);
        }
        "save" => {
            let state = required(p, "state")?;
            ensure!(
                matches!(
                    state,
                    "local"
                        | "ambiguous"
                        | "matched"
                        | "unmatched"
                        | "offline"
                        | "manual"
                        | "ignored"
                ),
                "Estado inválido"
            );
            let chosen = p.get("result").filter(|v| v["key"].is_string());
            if matches!(k.as_str(), "Mangá" | "Novel") {
                ensure!(text(&p["local"], "kind") == k.as_str() &&
                    chosen.is_none_or(|item| text(item, "kind") == k.as_str()),
                    "O formato da obra mudou. Confira a edição selecionada.");
            }
            let cover = chosen
                .and_then(|item| cache_cover(root, text(item, "cover")).ok())
                .unwrap_or_default();
            let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            if let Some(expected) = p.get("expectedState") {
                let current = rows(&tx, "SELECT state,result FROM identifications WHERE work=?",[work])?;
                let prior = &current[0];
                let old_key = prior["result"].as_str().and_then(|s|serde_json::from_str::<Value>(s).ok());
                if prior.get("state").and_then(Value::as_str) != expected.as_str() ||
                    old_key.as_ref().map(|v|text(v,"key")).unwrap_or("") != text(p,"expectedKey") {
                    if matches!(state,"manual"|"ignored") {bail!("A identificação mudou. Reabra a ficha.")}
                    return Ok(json!(false));
                }
            }
            if state == "local"
                && tx
                    .prepare("SELECT 1 FROM identifications WHERE work=? AND state<>'local'")?
                    .exists([work])?
            {
                return Ok(json!(false));
            }
            if state != "manual" && state != "ignored" {
                if p["retry"]!=true && tx.prepare("SELECT 1 FROM identifications WHERE work=? AND state IN ('manual','ignored')")?.exists([work])?{return Ok(json!(false))}
                if state != "local"
                    && !tx
                        .prepare(
                            "SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key='identifyOnline' AND value='no')",
                        )?
                        .exists([])?
                {
                    return Ok(json!(false));
                }
            }
            ensure!(data::work(&tx, work)?.0 == file, "A obra foi movida.");
            let mut renames=vec![];
            if let Some(others)=p["apply"].as_array().filter(|v|!v.is_empty()) {
                ensure!(state=="manual" && chosen.is_some(),"Confirme a ficha escolhida.");
                for target in others {
                    let key=required(target,"work")?;
                    let compatible=tx.prepare("SELECT 1 FROM library_decisions src
                      JOIN library_decisions dst ON src.batch=dst.batch
                      JOIN works w ON w.id=dst.work
                      LEFT JOIN identifications i ON i.work=w.id
                      WHERE src.work=? AND dst.work=? AND dst.plan=? AND w.kind=?
                        AND json_extract(src.plan,'$.title')=json_extract(dst.plan,'$.title')
                        AND coalesce(json_extract(src.plan,'$.edition'),'')=coalesce(json_extract(dst.plan,'$.edition'),'')
                        AND json_extract(src.plan,'$.axis')=json_extract(dst.plan,'$.axis')
                        AND coalesce(json_extract(src.plan,'$.season'),1)=coalesce(json_extract(dst.plan,'$.season'),1)
                        AND coalesce(i.state,'') NOT IN ('manual','ignored') AND i.result IS NULL
                        AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id)")?
                        .exists(params![work,key,required(target,"previous")?,k])?;
                    ensure!(compatible && key!=work && text(&target["local"],"kind")==k,
                      "Uma parte mudou de edição ou já possui uma escolha. Confira a seleção.");
                    if Path::new(&data::work(&tx,key)?.0).is_file() {
                        renames.push((key,text(target,"copyTitle")));
                    }
                    tx.execute("INSERT OR REPLACE INTO identifications(work,local,result,state,suggestions,cover)
                      VALUES(?,?,?,'manual',?,?)",params![key,target["local"].to_string(),
                        p["result"].to_string(),p["suggestions"].to_string(),cover])?;
                }
            }
            tx.execute("INSERT OR REPLACE INTO identifications(work,local,result,state,suggestions,cover) VALUES(?,?,?,?,?,?)",params![work,p["local"].to_string(),chosen.map(Value::to_string),state,p["suggestions"].to_string(),cover])?;
            // Keep unconfirmed matches and external files untouched.
            if path.is_file() && chosen.is_some() && matches!(state,"matched"|"manual") {
                renames.push((work,text(p,"copyTitle")));
            }
            library::managed::finish_titles(tx,&renames)?;
        }
        _ => bail!("Comando de identificação desconhecido"),
    }
    Ok(json!(true))
}
fn number(v: &Value) -> Option<i64> {
    v.as_i64().filter(|x| *x > 0)
}
pub fn search(p: &Value) -> Result<Value> {
    let q = required(p, "query")?.trim();
    ensure!(
        q.chars().count() <= 100,
        "Escolha um título de até 100 caracteres."
    );
    let mut results = vec![];
    match text(p, "provider") {
        "MAL Anime" | "MAL Mangá" => {
            let anime = text(p, "provider") == "MAL Anime";
            let collection = if anime { "anime" } else { "manga" };
            let mut url = Url::parse(&format!("https://api.jikan.moe/v4/{collection}"))?;
            url.query_pairs_mut()
                .append_pair("q", q)
                .append_pair("sfw", "true")
                .append_pair("limit", "12");
            let bytes = match fetch(url.as_str(), None) {
                Ok(bytes) => bytes,
                Err(_) => {
                    let found =
                        search(&json!({"query":q,"provider":if anime{"Anime"}else{"Mangá"}}))?;
                    let linked: Vec<_> = found
                        .as_array()
                        .context("AniList indisponível")?
                        .iter()
                        .filter(|v| v["mal"].is_number())
                        .cloned()
                        .collect();
                    ensure!(
                        !linked.is_empty(),
                        "Jikan indisponível e sem referência cruzada no AniList."
                    );
                    return Ok(json!(linked));
                }
            };
            let doc: Value = serde_json::from_slice(&bytes)?;
            for item in doc["data"].as_array().context("MyAnimeList indisponível")? {
                let Some(id) = number(&item["mal_id"]) else {
                    continue;
                };
                let kind = if anime {
                    "Anime"
                } else if text(item, "type").to_ascii_lowercase().contains("novel") {
                    "Novel"
                } else {
                    "Mangá"
                };
                let year = item["year"].as_i64().or_else(|| {
                    text(&item[if anime { "aired" } else { "published" }], "from")
                        .get(..4)?
                        .parse()
                        .ok()
                });
                let genres: Vec<_> = item["genres"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|v| text(v, "name"))
                    .collect();
                let title = item["title_japanese"]
                    .as_str()
                    .unwrap_or(text(item, "title"));
                results.push(json!({"provider":"MyAnimeList","author":item["authors"][0]["name"],"studios":item["studios"],"key":format!("mal:{collection}:{id}"),"mal":id,"kind":kind,"year":year,"title":title,"alt":item["title"],"english":item["title_english"],"synonyms":item["title_synonyms"],"format":item["type"],"score":item["score"],"genres":genres,"synopsis":item["synopsis"],"cover":item["images"]["jpg"]["large_image_url"],"total":item[if anime{"episodes"}else{"volumes"}],"chapters":item["chapters"]}));
            }
        }
        "TMDB" => {
            let mut url = Url::parse("https://api.themoviedb.org/3/search/multi")?;
            url.query_pairs_mut()
                .append_pair("query", q)
                .append_pair("language", "pt-BR")
                .append_pair("include_adult", "false");
            let doc: Value = serde_json::from_slice(&fetch(url.as_str(), None)?)?;
            return tmdb_items(&doc);
        }
        "Jiten" => {
            let mut endpoint = Url::parse("https://api.jiten.moe/api/media-deck/get-media-decks")?;
            endpoint.query_pairs_mut().append_pair("titleFilter", q);
            let doc: Value = serde_json::from_slice(&fetch(endpoint.as_str(), None)?)?;
            for item in doc["data"]
                .as_array()
                .context("Resposta inválida do Jiten")?
                .iter()
                .take(16)
            {
                let Some(id) = number(&item["deckId"]) else {
                    continue;
                };
                let kind = match item["mediaType"].as_i64() {
                    Some(1) => "Anime",
                    Some(9) => "Mangá",
                    Some(4) => "Novel",
                    Some(2) => "Série",
                    Some(3) => "Filme",
                    _ => "Outra",
                };
                let alias = item["links"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|v| text(v, "url").strip_prefix("https://anilist.co/"))
                    .find_map(|s| {
                        let (tag, key) = s.split_once('/')?;
                        if !matches!(tag, "anime" | "manga") {
                            return None;
                        }
                        Some(format!(
                            "anilist:{}",
                            key.split('/').next()?.parse::<i64>().ok()?
                        ))
                    });
                results.push(json!({"provider":"Jiten","key":format!("jiten:{id}"),"alias":alias,"kind":kind,"title":item["originalTitle"],"alt":item["romajiTitle"],"year":text(item,"releaseDate").get(..4),"cover":item["coverName"],"difficulty":item["difficultyRaw"],"words":item["uniqueWordCount"]}));
            }
        }
        "Anime" | "Mangá" => {
            let anime = text(p, "provider") == "Anime";
            let body = json!({"query":"query($q:String!,$t:MediaType!){Page(perPage:12){media(search:$q,type:$t,isAdult:false){id idMal format synonyms genres status duration season studios(isMain:true){nodes{name}} staff(perPage:4){edges{role node{name{full}}}} averageScore description(asHtml:false) title{native romaji english} coverImage{extraLarge large}startDate{year} episodes volumes chapters}}}","variables":{"q":q,"t":if anime{"ANIME"}else{"MANGA"}}});
            let doc: Value =
                serde_json::from_slice(&fetch("https://graphql.anilist.co", Some(body))?)?;
            for item in doc["data"]["Page"]["media"]
                .as_array()
                .context("Consulta indisponível no AniList")?
            {
                let Some(id) = number(&item["id"]) else {
                    continue;
                };
                let kind = if anime {
                    "Anime"
                } else if item["format"] == "NOVEL" {
                    "Novel"
                } else {
                    "Mangá"
                };
                results.push(json!({"provider":"AniList","key":format!("anilist:{id}"),"mal":item["idMal"],"kind":kind,"title":item["title"]["native"],"alt":item["title"]["romaji"],"english":item["title"]["english"],"synonyms":item["synonyms"],"format":item["format"],"genres":item["genres"],"status":item["status"],"duration":item["duration"],"season":item["season"],"studios":item["studios"]["nodes"],"staff":item["staff"]["edges"],"score":number(&item["averageScore"]).map(|s|s as f64/10.0),"synopsis":item["description"],"chapters":item["chapters"],"year":item["startDate"]["year"],"cover":item["coverImage"]["extraLarge"].as_str().or(item["coverImage"]["large"].as_str()),"total":if anime {number(&item["episodes"])}else{number(&item["volumes"])} }));
            }
        }
        "Livros" => {
            let mut endpoint = Url::parse("https://ndlsearch.ndl.go.jp/api/opensearch")?;
            endpoint
                .query_pairs_mut()
                .append_pair("title", q)
                .append_pair("cnt", "12");
            return Ok(json!({"xml":String::from_utf8(fetch(endpoint.as_str(),None)?)?}));
        }
        _ => bail!("Fonte desconhecida"),
    }
    Ok(json!(results))
}
fn cover_url(src: &str) -> Result<Url> {
    let url = Url::parse(src)?;
    ensure!(
        url.scheme() == "https"
            && url.port().is_none()
            && matches!(
                url.host_str(),
                Some(
                    "s4.anilist.co"
                        | "s.anilist.co"
                        | "cdn.jiten.moe"
                        | "cdn.myanimelist.net"
                        | "image.tmdb.org"
                )
            ),
        "Fonte não reconhecida"
    );
    Ok(url)
}
fn cover_data(url: &Url) -> Result<(&'static str, Vec<u8>)> {
    let data = fetch(url.as_str(), None)?;
    let mime = if data.starts_with(&[255,216,255]) { "image/jpeg" }
        else if data.starts_with(b"\x89PNG\r\n\x1a\n") { "image/png" }
        else if data.starts_with(b"RIFF") && data.get(8..12)==Some(b"WEBP") { "image/webp" }
        else { bail!("Formato de capa indisponível") };
    Ok((mime,data))
}
// Unconfirmed covers stay in memory. Only a confirmed selection enters the media library.
pub(super) fn preview_cover(src: &str) -> Result<String> {
    use base64::{Engine,engine::general_purpose::STANDARD};
    let (mime,data) = cover_data(&cover_url(src)?)?;
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(data)))
}
pub(super) fn cache_cover(root: &Path, src: &str) -> Result<String> {
    use sha2::{Digest, Sha256};
    let url = cover_url(src)?;
    std::fs::create_dir_all(root.join("media"))?;
    let file = root
        .join("media")
        .join(format!("cover-{:x}.jpg", Sha256::digest(src)));
    if !file.exists() {
        let (_, data) = cover_data(&url)?;
        std::fs::write(&file, data)?;
    }
    Ok(file.to_string_lossy().into_owned())
}
pub fn register(root: &Path, conn: &mut Connection, p: &Value) -> Result<Value> {
    let key = required(p, "key")?;
    let alias = text(p, "alias");
    let cover = cache_cover(root, text(p, "cover")).unwrap_or_default();
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let old = rows(
        &tx,
        "SELECT work,metadata FROM catalog WHERE source IN (?1,NULLIF(?2,'')) OR alias IN (?1,NULLIF(?2,''))",
        params![key, alias],
    )?;
    let work = if let Some(existing) = old[0]["work"].as_str() {
        existing.to_string()
    } else if !text(p, "work").is_empty() {
        let w = text(p, "work");
        ensure!(
            tx.prepare("SELECT 1 FROM works WHERE id=?")?.exists([w])?,
            "Obra ausente"
        );
        w.to_string()
    } else {
        let id = uuid::Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO works(id,title,kind,status,changed) VALUES (?,?,?,?,?)",
            params![
                id,
                required(p, "title")?,
                required(p, "kind")?,
                required(p, "status")?,
                stamp()
            ],
        )?;
        id
    };
    let mut info = p.clone();
    if let Some(prev) = old[0]["metadata"].as_str() {
        let previous: Value = serde_json::from_str(prev)?;
        for k in ["words", "difficulty", "total", "mal"] {
            if info[k].is_null() {
                info[k] = previous[k].clone()
            }
        }
    }
    tx.execute(
        "UPDATE works SET cover=COALESCE(NULLIF(?,''),cover) WHERE id=?",
        params![cover, work],
    )?;
    tx.execute("INSERT INTO catalog VALUES (?,?,?,?) ON CONFLICT(work) DO UPDATE SET metadata=excluded.metadata,alias=COALESCE(NULLIF(excluded.alias,''),catalog.alias)",params![work,key,alias,info.to_string()])?;
    event(&tx, "catalog", &work, &info)?;
    library::managed::finish_title(
        tx,
        &work,
        if text(p, "work") == work {
            text(p, "copyTitle")
        } else {
            ""
        },
    )?;
    Ok(json!({"id":work,"known":old[0]["work"].is_string()}))
}
fn tmdb_items(doc: &Value) -> Result<Value> {
    let mut results = vec![];
    for t in doc["results"]
        .as_array()
        .context("Resposta TMDB inválida")?
    {
        let ty = text(t, "media_type");
        if !matches!(ty, "movie" | "tv") {
            continue;
        }
        let Some(id) = number(&t["id"]) else { continue };
        let movie = ty == "movie";
        let cover = t["poster_path"]
            .as_str()
            .map(|s| format!("https://image.tmdb.org/t/p/w500{s}"));
        results.push(json!({"provider":"TMDB","key":format!("tmdb:{ty}:{id}"),"kind":if movie{"Filme"}else{"Série"},"title":t[if movie{"original_title"}else{"original_name"}],"alt":t[if movie{"title"}else{"name"}],"year":text(t,if movie{"release_date"}else{"first_air_date"}).get(..4),"synopsis":t["overview"],"cover":cover,"score":t["vote_average"]}));
    }
    Ok(json!(results))
}

fn epub_cover(root: &Path, path: &Path) -> Result<String> {
    use quick_xml::{Reader, events::Event};
    use sha2::{Digest, Sha256};
    use std::io::Read;
    let file = media::verify_file(path.to_str().context("Arquivo ausente")?, &["epub"])?;
    let code = Sha256::digest(format!("{}:{}", file.display(), library::signature(&file)?));
    let out = root.join("media").join(format!("epub-{code:x}.jpg"));
    if out.is_file() {
        return Ok(out.to_string_lossy().into_owned());
    }
    let mut zip = zip::ZipArchive::new(std::fs::File::open(file)?)?;
    let opf = zip
        .file_names()
        .find(|n| n.to_ascii_lowercase().ends_with(".opf"))
        .context("Manifesto ausente")?
        .to_owned();
    let mut manifest = String::new();
    zip.by_name(&opf)?
        .take(2_000_000)
        .read_to_string(&mut manifest)?;
    let mut xml = Reader::from_str(&manifest);
    let mut cover = String::new();
    let mut items = vec![];
    loop {
        match xml.read_event()? {
            Event::Start(e) | Event::Empty(e) => {
                let attr = |k: &str| {
                    e.attributes()
                        .flatten()
                        .find(|a| a.key.as_ref() == k)
                        .map(|a| a.value.into_owned())
                        .unwrap_or_default()
                };
                match e.local_name().as_ref() {
                    "meta" if attr("name") == "cover" => cover = attr("content"),
                    "item" if attr("media-type").starts_with("image/") => items.push((
                        attr("id"),
                        attr("href"),
                        attr("properties").contains("cover-image"),
                    )),
                    _ => (),
                }
            }
            Event::Eof => break,
            _ => (),
        }
    }
    let (_, href, _) = items
        .iter()
        .find(|(id, _, prop)| *prop || (!cover.is_empty() && *id == cover))
        .context("Sem capa declarada")?;
    let base = Url::parse("https://local.invalid/")?
        .join(&opf)?
        .join(href)?;
    let mut bytes = Vec::new();
    zip.by_name(base.path().trim_start_matches('/'))?
        .take(12_000_001)
        .read_to_end(&mut bytes)?;
    ensure!(
        bytes.len() <= 12_000_000
            && (bytes.starts_with(&[255, 216, 255])
                || bytes.starts_with(b"\x89PNG\r\n\x1a\n")
                || bytes.get(8..12) == Some(b"WEBP")),
        "Formato de capa inválido"
    );
    std::fs::create_dir_all(root.join("media"))?;
    std::fs::write(&out, bytes)?;
    Ok(out.to_string_lossy().into_owned())
}
#[cfg(test)]
mod catalog_tests {
    use super::*;
    #[test]
    fn tmdb_preserves_movie_and_tv_identifiers() {
        let data = json!({"results":[{"media_type":"movie","id":7,"original_title":"映画","release_date":"2023-01-01","title":"Filme","poster_path":"/film.jpg","overview":"Sinopse"},{"media_type":"person","id":7},{"media_type":"tv","id":7,"original_name":"番組","first_air_date":"2025-03-13","name":"Série"}]});
        let entries = tmdb_items(&data).unwrap();
        assert_eq!(entries.as_array().unwrap().len(), 2);
        assert_eq!(entries[0]["key"], "tmdb:movie:7");
        assert_eq!(entries[0]["synopsis"], "Sinopse");
        assert_eq!(entries[1]["key"], "tmdb:tv:7");
        assert_eq!(entries[1]["year"], "2025");
    }
}
