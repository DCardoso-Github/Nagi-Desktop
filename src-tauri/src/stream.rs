use super::*;
use chrono::Datelike;
use tauri::Url;

fn hash(p: &Value) -> Result<&str> {
    let h = required(p, "hash")?;
    ensure!(
        h.len() == 40 && h.bytes().all(|c| c.is_ascii_hexdigit()),
        "Identificador de torrent inválido."
    );
    Ok(h)
}

pub(super) fn run(p: &Value) -> Result<Value> {
    match required(p, "op")? {
        "feed" => {
            let now = chrono::Utc::now() + chrono::Duration::hours(9);
            let seasons = ["WINTER", "SPRING", "SUMMER", "FALL"];
            let season = p["season"].as_str().unwrap_or(seasons[(now.month0()/3) as usize]);
            let year = p["year"].as_i64().unwrap_or(i64::from(now.year()));
            let page = p["page"].as_i64().unwrap_or(1);
            ensure!(seasons.contains(&season) && (1917..=i64::from(now.year()+2)).contains(&year)
                && (1..=200).contains(&page), "Confira o ano e a temporada.");
            let body = json!({"query":include_str!("../../src/stream.graphql"),
                "variables":{"season":season,"year":year,"page":page,"now":stamp()/1000}});
            let reply: Value =
                serde_json::from_slice(&catalog::fetch("https://graphql.anilist.co", Some(body))?)?;
            ensure!(reply["data"].is_object(), "O AniList está indisponível.");
            Ok(reply["data"].clone())
        }
        "nyaa" => {
            let q = required(p, "query")?.trim();
            ensure!(
                !q.is_empty() && q.len() <= 600,
                "Confira o título da busca."
            );
            let mut u = Url::parse("https://nyaa.si/")?;
            let group = match (p["manga"] == true, p["raw"] == true) {
                (true, true) => "3_3",
                (true, false) => "3_0",
                (false, true) => "1_4",
                (false, false) => "1_0",
            };
            u.query_pairs_mut()
                .extend_pairs([("page", "rss"), ("c", group), ("f", "0"), ("q", q)]);
            Ok(Value::String(String::from_utf8(catalog::fetch(
                u.as_str(),
                None,
            )?)?))
        }
        "magnet" => {
            let uri = format!("magnet:?xt=urn:btih:{}", hash(p)?);
            #[cfg(windows)]
            {
                use std::ptr::null;
                use windows_sys::Win32::UI::Shell::ShellExecuteW;
                let src = uri.encode_utf16().chain([0]).collect::<Vec<_>>();
                let code = unsafe {
                    ShellExecuteW(
                        std::ptr::null_mut(),
                        null(),
                        src.as_ptr(),
                        null(),
                        null(),
                        1,
                    )
                };
                ensure!(
                    code as isize > 32,
                    "Instale um cliente BitTorrent e associe os links magnet."
                );
                Ok(json!(true))
            }
            #[cfg(not(windows))]
            {
                let _ = uri;
                bail!("Use um cliente de torrents para abrir o link magnet.")
            }
        }
        _ => bail!("Operação desconhecida."),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn magnet_only_accepts_an_info_hash() {
        assert!(hash(&json!({"hash":"abcdef0123456789abcdef0123456789abcdef01"})).is_ok());
        assert!(hash(&json!({"hash":"file:///C:/abc"})).is_err());
        assert!(hash(&json!({"hash":"0".repeat(39)+"&"})).is_err());
    }
}
