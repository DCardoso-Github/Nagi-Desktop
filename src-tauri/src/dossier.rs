//! Read only, fixed destinations. No URL, title, path or credentials from the webview.
use super::*;
const QUERY: &str = "query($id:Int!,$credits:Boolean!){Media(id:$id,isAdult:false){id idMal type format title{native romaji english}status countryOfOrigin startDate{year month day}endDate{year month day}description(asHtml:false)genres tags{name rank isMediaSpoiler isGeneralSpoiler}episodes duration chapters volumes averageScore popularity studios(isMain:true){nodes{name}}relations{edges{relationType node{id type title{native romaji}format isAdult coverImage{large}startDate{year month day}}}}staff(perPage:24){edges{role node{name{full native}}}} characters(perPage:20,sort:[ROLE,RELEVANCE]) @include(if:$credits){edges{node{name{full native}}voiceActors(language:JAPANESE){name{full native}}}}}}";
pub(super) fn detail(root: &Path, p: &Value) -> Result<Value> {
    let source = required(p, "source")?;
    let id = required(p, "id")?;
    let section = required(p, "section")?;
    let n = p["page"].as_u64().unwrap_or(1);
    ensure!(
        matches!(section, "core" | "credits" | "parts") && n <= 500,
        "Página inválida."
    );
    ensure!(
        id.bytes().all(|c| c.is_ascii_digit())
            && (if source == "isbn" {
                id.len() == 13 && (id.starts_with("978") || id.starts_with("979"))
            } else {
                id.len() <= 9 && !id.starts_with('0')
            }),
        "Identificador inválido."
    );
    let bytes = match source {
        "isbn" => catalog::fetch(&format!("https://api.openbd.jp/v1/get?isbn={id}"), None)?,
        "anilist" | "via-anime" | "via-manga" => catalog::fetch(
            "https://graphql.anilist.co",
            Some(json!({"query":match source{
                    "via-anime"=>QUERY.replace("Media(id:", "Media(type:ANIME,idMal:"),
                    "via-manga"=>QUERY.replace("Media(id:", "Media(type:MANGA,idMal:"),
                    _=>QUERY.to_owned(),
                },"variables":{"id":id.parse::<u32>()?,"credits":section=="credits"}})),
        )?,
        "mal-anime" | "mal-manga" => {
            let kind = if source == "mal-anime" {
                "anime"
            } else {
                "manga"
            };
            let path = match section {
                "parts" => format!("episodes?page={}", n.max(1)),
                "credits" => "characters".into(),
                _ => "full".into(),
            };
            catalog::fetch(
                &format!("https://api.jikan.moe/v4/{kind}/{id}/{path}"),
                None,
            )?
        }
        "tvmaze" => {
            let path = match section {
                "parts" => "/episodes?specials=1",
                "credits" => "/cast",
                _ => "",
            };
            catalog::fetch(&format!("https://api.tvmaze.com/shows/{id}{path}"), None)?
        }
        "tmdb-tv" | "tmdb-movie" => {
            let key = film_catalog::credential(root)?.context("Conecte o TMDB em Ajustes.")?;
            let kind = if source == "tmdb-tv" { "tv" } else { "movie" };
            let path = match section {
                "parts" => format!("/season/{n}"),
                "credits" => "/credits".into(),
                _ => "".into(),
            };
            return film_catalog::request(
                &format!("{kind}/{id}{path}"),
                &[("language", "pt-BR")],
                &key,
            );
        }
        _ => bail!("Fonte não reconhecida"),
    };
    Ok(serde_json::from_slice(&bytes)?)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_unknown_or_injected_routes() {
        for (source, id) in [
            ("unknown", "1"),
            ("anilist", "1/2"),
            ("tmdb-tv", "1?season=2"),
            ("isbn", "123"),
            ("tvmaze", "https://localhost"),
        ] {
            assert!(
                detail(
                    Path::new("."),
                    &json!({"source":source,"id":id,"section":"core"})
                )
                .is_err()
            );
        }
    }
}
