use crate::media;
use anyhow::{ensure, Result};
use std::io::{BufReader, Read};
use std::path::Path;
use std::process::Stdio;

// Stream the selected track through a speech band filter. Preserve the
// presentation timeline including any silence before the first audio packet.
pub fn levels(path: &Path, index: u64) -> Result<Vec<u8>> {
    ensure!(
        path.is_file(),
        "Baixe o vídeo neste dispositivo para analisar o áudio."
    );
    let mut child = media::cmd("ffmpeg")
        .args(["-nostdin", "-v", "error", "-i"])
        .arg(path)
        .args([
            "-map",
            &format!("0:a:{index}"),
            "-t",
            "21600",
            "-af",
            "aresample=8000:async=1:first_pts=0,highpass=f=160,lowpass=f=3400",
            "-ac",
            "1",
            "-ar",
            "8000",
            "-f",
            "s16le",
            "pipe:1",
        ])
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()?;
    let mut data = BufReader::new(child.stdout.take().unwrap());
    let mut frame = [0u8; 640];
    let mut result = Vec::new();
    while data.read_exact(&mut frame).is_ok() {
        let power = frame
            .chunks_exact(2)
            .map(|s| {
                let x = i16::from_le_bytes([s[0], s[1]]) as f64;
                x * x
            })
            .sum::<f64>()
            / 320.;
        result.push((10. * (1. + power).log10()).round() as u8);
    }
    drop(data);
    ensure!(
        child.wait()?.success() && !result.is_empty(),
        "Não foi possível analisar esta faixa de áudio."
    );
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selected_audio_retains_leading_silence() {
        let file = std::env::temp_dir().join(format!("sync-{}.mkv", uuid::Uuid::new_v4()));
        let status = media::cmd("ffmpeg")
            .args([
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=s=32x32:d=3",
                "-f",
                "lavfi",
                "-i",
                "anullsrc=d=3",
                "-f",
                "lavfi",
                "-i",
                "sine=f=600:d=1",
                "-map",
                "0:v",
                "-map",
                "1:a",
                "-map",
                "2:a",
                "-filter:a:1",
                "adelay=1000:all=1",
                "-c:v",
                "mpeg4",
                "-c:a",
                "pcm_s16le",
            ])
            .arg(&file)
            .status()
            .unwrap();
        assert!(status.success());
        let silent = levels(&file, 0).unwrap();
        let voice = levels(&file, 1).unwrap();
        let _ = std::fs::remove_file(file);
        assert!(silent.iter().all(|x| *x == 0));
        assert!(voice[..24].iter().all(|x| *x < 20));
        assert!(voice[26..49].iter().all(|x| *x > 50));
    }
}
