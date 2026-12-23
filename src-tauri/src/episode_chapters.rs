use super::*;

pub fn probe(c: &Connection, id: &str) -> Result<Value> {
    let (path, kind, _) = data::work(c, id)?;
    ensure!(
        kind == "Vídeo" && Path::new(&path).is_file(),
        "Vídeo indisponível."
    );
    inspect(Path::new(&path))
}

fn inspect(path: &Path) -> Result<Value> {
    let output = media::cmd("ffprobe")
        .args([
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-show_entries",
            "format=duration:chapter=start_time,end_time:chapter_tags=title",
            "-of",
            "json",
            "-i",
        ])
        .arg(path)
        .output()?;
    ensure!(
        output.status.success(),
        "Não foi possível ler os capítulos."
    );
    let data: Value = serde_json::from_slice(&output.stdout)?;
    Ok(json!({
        "duration": data["format"]["duration"],
        "chapters": data["chapters"].as_array().cloned().unwrap_or_default()
    }))
}

pub fn lookup(c: &Connection, p: &Value) -> Result<Value> {
    let allowed: bool = c.query_row(
        "SELECT NOT EXISTS(SELECT 1 FROM settings WHERE key='identifyOnline' AND value='no')",
        [],
        |r| r.get(0),
    )?;
    let mut mal = p["mal"].as_u64().unwrap_or(0);
    let episode = p["episode"].as_u64().unwrap_or(0);
    let duration = p["duration"].as_f64().unwrap_or(0.);
    if allowed && mal == 0 {
        if let Some(id) = p["anilist"].as_u64().filter(|id| *id > 0) {
            let body = json!({"query":"query($id:Int!){Media(id:$id,type:ANIME){idMal}}","variables":{"id":id}});
            let data: Value = serde_json::from_slice(&catalog::fetch("https://graphql.anilist.co", Some(body))?)?;
            mal = data["data"]["Media"]["idMal"].as_u64().unwrap_or(0);
        }
    }
    ensure!(
        allowed && mal > 0 && episode > 0 && duration > 0. && duration <= 86400.,
        "Consulta de capítulos indisponível."
    );
    let url = format!("https://api.aniskip.com/v2/skip-times/{mal}/{episode}?types=op&types=ed&types=recap&episodeLength={duration:.3}");
    let bytes = catalog::fetch(&url, None)?;
    let reply: Value = serde_json::from_slice(&bytes)?;
    ensure!(
        matches!(reply["statusCode"].as_u64(), Some(200 | 404)),
        "AniSkip indisponível."
    );
    Ok(reply)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chapter_times_are_seconds_and_keep_postcredits() -> Result<()> {
        if media::cmd("ffprobe").arg("-version").output().is_err()
            || media::cmd("ffmpeg").arg("-version").output().is_err()
        {
            return Ok(());
        }
        let dir =
            std::env::temp_dir().join(format!("nagi-chapters-{}-{}", std::process::id(), stamp()));
        std::fs::create_dir_all(&dir)?;
        let file = dir.join("episode.mkv");
        let chapters = dir.join("chapters.txt");
        std::fs::write(&chapters, ";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=5000\nEND=15250\ntitle=オープニング\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=18000\nEND=29000\ntitle=ED\n")?;
        let result = media::cmd("ffmpeg")
            .args([
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=s=32x32:r=1:d=32",
                "-i",
            ])
            .arg(&chapters)
            .args(["-map_chapters", "1", "-c:v", "ffv1"])
            .arg(&file)
            .output()?;
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        let data = inspect(&file)?;
        std::fs::remove_file(file)?;
        std::fs::remove_file(chapters)?;
        std::fs::remove_dir(dir)?;
        assert_eq!(data["chapters"][0]["tags"]["title"], "オープニング");
        assert_eq!(
            data["chapters"][0]["end_time"]
                .as_str()
                .unwrap()
                .parse::<f64>()?,
            15.25
        );
        assert_eq!(
            data["chapters"][1]["end_time"]
                .as_str()
                .unwrap()
                .parse::<f64>()?,
            29.
        );
        Ok(())
    }
}
