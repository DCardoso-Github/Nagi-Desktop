//! Mine one continuous utterance, with one gain for the entire recording.
use super::media::cmd;
use anyhow::{ensure, Context, Result};
use std::{fs, io::Write, path::Path};
use uuid::Uuid;

const RATE: usize = 24_000;
const LIMIT: f64 = 90.;

// Keep in sync with the defaults shown in ClipMargins. A manual selection
// (including explicit zero margins) must never get a second set of handles.
pub(crate) fn bounds(start: f64, end: f64, exact: bool) -> Result<(f64, f64)> {
    ensure!(
        start >= 0. && end.is_finite() && end > start && end - start <= LIMIT,
        "Trecho de áudio inválido"
    );
    let room = if exact { 0. } else { LIMIT - (end - start) };
    let tail = room.min(0.16);
    let lead = (room - tail).min(0.12).min(start);
    Ok((start - lead, end - start + lead + tail))
}

pub(crate) fn center_available(path: &Path, track: u64) -> bool {
    let Ok(probe) = cmd("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            &format!("a:{track}"),
            "-show_entries",
            "stream=channel_layout",
            "-of",
            "csv=p=0",
        ])
        .arg(path)
        .output()
    else {
        return false;
    };
    probe.status.success()
        && matches!(
            String::from_utf8_lossy(&probe.stdout).trim(),
            "3.0" | "4.0" | "5.0" | "5.0(side)" | "5.1" | "5.1(side)" | "6.1" | "7.1" | "7.1(wide)"
        )
}

fn meter(log: &str, key: &str) -> Option<f64> {
    log.lines().rev().find_map(|line| {
        let n = line
            .trim()
            .strip_prefix(key)?
            .split_whitespace()
            .next()?
            .parse::<f64>()
            .ok()?;
        n.is_finite().then_some(n)
    })
}

fn decode(
    path: &Path,
    track: u64,
    start: f64,
    length: f64,
    center: bool,
    measure: bool,
    enhance: bool,
) -> Result<(Vec<f32>, String)> {
    // Keep the dialogue in surround mixes. A conventional mono fold-down
    // attenuates the centre and adds the music from the surround channels.
    // At 48 kHz dialoguenhance buffers 1536 samples and afftdn 1200.
    // Pad and trim by exactly that amount so the last consonant survives.
    let mix = if enhance && center {
        "aresample=48000,pan=mono|c0=0.96*FC+0.02*FL+0.02*FR,apad=pad_len=1200,highpass=f=110,lowpass=f=8600,equalizer=f=2600:t=q:w=1:g=2,afftdn=nr=8:nf=-44:tn=1,atrim=start_sample=1200,asetpts=PTS-STARTPTS"
    } else if enhance {
        "aresample=48000,aformat=channel_layouts=stereo,apad=pad_len=2736,dialoguenhance=original=0.35:enhance=2.5:voice=4,pan=mono|c0=0.8*FC+0.1*FL+0.1*FR,highpass=f=110,lowpass=f=8600,equalizer=f=2600:t=q:w=1:g=2,afftdn=nr=8:nf=-44:tn=1,atrim=start_sample=2736,asetpts=PTS-STARTPTS"
    } else if center {
        "pan=mono|c0=0.8*FC+0.1*FL+0.1*FR"
    } else {
        "aformat=channel_layouts=mono"
    };
    let analyze = if measure {
        ",ebur128=peak=true:framelog=verbose"
    } else {
        ""
    };
    let duration = format!("{length:.6}");
    let out = cmd("ffmpeg")
        .args([
            "-nostdin",
            "-hide_banner",
            "-nostats",
            "-loglevel",
            "info",
            "-ss",
            &format!("{start:.6}"),
            "-i",
        ])
        .arg(path)
        .args([
            "-map",
            &format!("0:a:{track}"),
            "-vn",
            "-t",
            &duration,
            "-af",
            &format!("atrim=duration={duration},{mix}{analyze}"),
            "-ar",
            "24000",
            "-ac",
            "1",
            "-f",
            "f32le",
            "pipe:1",
        ])
        .output()
        .context("O FFmpeg não está disponível")?;
    ensure!(
        out.status.success() && out.stdout.len() >= 4 && out.stdout.len() <= RATE * 90 * 4,
        "Não foi possível extrair a fala. Confira o intervalo e a faixa."
    );
    let samples = out
        .stdout
        .chunks_exact(4)
        .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
        .collect();
    Ok((samples, String::from_utf8_lossy(&out.stderr).into_owned()))
}

fn gain(samples: &[f32], log: &str) -> f32 {
    let peak = samples.iter().fold(0f32, |p, s| p.max(s.abs())) as f64;
    if peak < 0.001 {
        return 1.;
    }
    let peak_db = (20. * peak.log10()).max(meter(log, "Peak:").unwrap_or(f64::NEG_INFINITY));
    // EBU R128 needs at least one 400 ms block. Use RMS for shorter clips
    // or older FFmpeg builds, and never pull near-silence up to speech level.
    let level = meter(log, "I:").filter(|v| *v > -69.).unwrap_or_else(|| {
        let power = samples.iter().map(|s| (*s as f64).powi(2)).sum::<f64>() / samples.len() as f64;
        10. * power.log10()
    });
    let db = if level < -55. {
        0.
    } else {
        (-18.5 - level).min(24.)
    };
    10f64.powf(db.min(-1.8 - peak_db) / 20.) as f32
}

fn wave(samples: &[f32], multiplier: f32, pad: bool) -> Vec<u8> {
    // Guard the first and last syllables when a device wakes up or the
    // reader resumes. Fade only the outer 5 ms, never the pauses within.
    let (lead, tail) = if pad { (RATE / 20, RATE / 10) } else { (0,0) };
    let fade = (RATE / 200).min(samples.len() / 4).max(1);
    let bytes = 2 * (lead + samples.len() + tail);
    let mut out = Vec::with_capacity(44 + bytes);
    out.extend(b"RIFF");
    out.extend(((bytes + 36) as u32).to_le_bytes());
    out.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
    out.extend((RATE as u32).to_le_bytes());
    out.extend((2 * RATE as u32).to_le_bytes());
    out.extend(b"\x02\0\x10\0data");
    out.extend((bytes as u32).to_le_bytes());
    out.resize(44 + lead * 2, 0);
    for (i, s) in samples.iter().enumerate() {
        let edge = i.min(samples.len() - 1 - i).min(fade) as f32 / fade as f32;
        out.extend(((s * multiplier * edge * 32767.).round() as i16).to_le_bytes());
    }
    out.resize(44 + bytes, 0);
    out
}

pub fn extract(
    root: &Path,
    input: &Path,
    start: f64,
    end: f64,
    track: u64,
    exact: bool,
) -> Result<String> {
    extract_with_voice(root,input,start,end,track,exact,false)
}

pub fn extract_with_voice(
    root: &Path,
    input: &Path,
    start: f64,
    end: f64,
    track: u64,
    exact: bool,
    enhance: bool,
) -> Result<String> {
    let (pcm,log)=render(input,start,end,track,exact,enhance)?;
    encode(root,&pcm,&log,true)
}

fn render(input:&Path,start:f64,end:f64,track:u64,exact:bool,enhance:bool)->Result<(Vec<f32>,String)>{
    let (at, length) = bounds(start, end, exact)?;
    let center = center_available(input, track);
    let (pcm, log) = decode(input, track, at, length, center, true, enhance)
        .or_else(|_| decode(input, track, at, length, false, false, false))?;
    let (pcm, log) = if center && pcm.iter().all(|s| s.abs() < 0.001) {
        decode(input, track, at, length, false, true, false).unwrap_or((pcm, log))
    } else {
        (pcm, log)
    };
    Ok((pcm,log))
}

pub fn preview(c:&rusqlite::Connection,p:&serde_json::Value)->Result<serde_json::Value>{
    use base64::{Engine,engine::general_purpose::STANDARD};
    let id=super::required(p,"work")?;
    let (path,kind,_)=super::data::work(c,id)?;
    super::capture::check_source(c,p,&path)?;
    let source=match kind.as_str(){
        "Vídeo"|"Escuta"=>path,
        "Novel"=>super::study::attachment(c,id)?.context("Narração indisponível.")?,
        _=>anyhow::bail!("Escolha uma obra com áudio."),
    };
    let file=super::media::verify_file(&source,&["mp4","mkv","webm","mp3","flac","aac","wav","m4a","m4b","ogg","opus"])?;
    let from=p["start"].as_f64().context("Início ausente.")?;
    let to=p["end"].as_f64().context("Fim ausente.")?;
    let track=p["track"].as_u64().unwrap_or(0);
    let (pcm,log)=if p["isolate"]==true{
        super::isolation::render(&file,from,to,track,true)?
    }else{render(&file,from,to,track,true,p["enhance"]==true)?};
    let wav=wave(&pcm,gain(&pcm,&log),false);
    Ok(serde_json::json!(format!("data:audio/wav;base64,{}",STANDARD.encode(wav))))
}

// Prepare a local A/B comparison. Only a card edit can select the other version.
pub fn variant(root: &Path, db: &rusqlite::Connection, id: &str) -> Result<serde_json::Value> {
    use rusqlite::{params, OptionalExtension};
    use serde_json::json;
    let voice: String = db.query_row("SELECT voice FROM examples WHERE id=? AND synth=0 AND voice<>''",
        [id], |r| r.get(0)).optional()?.context("Este exemplo não tem uma gravação.")?;
    let cache = db.query_row(
        "SELECT original,enhanced FROM voice_variants WHERE example=?", [id],
        |r| Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?))).optional()?;
    if let Some((original,enhanced)) = &cache {
        if &voice == enhanced {
            ensure!(Path::new(&original).is_file(), "A gravação original não está neste dispositivo.");
            return Ok(json!({"mode":"original","file":original}));
        }
        if &voice == original && Path::new(enhanced).is_file() {
            return Ok(json!({"mode":"enhanced","file":enhanced}));
        }
    }
    let path = super::media::verify_file(&voice,&["wav","mp3","m4a","aac","flac","webm","ogg","oga","opus","wma","mp4"])?;
    let probe = cmd("ffprobe").args(["-v","error","-show_entries","format=duration","-of","csv=p=0"])
        .arg(&path).output()?;
    let duration: f64 = String::from_utf8_lossy(&probe.stdout).trim().parse().context("Duração indisponível.")?;
    bounds(0.,duration,true)?;
    let (pcm,log) = decode(&path,0,0.,duration,center_available(&path,0),true,true)?;
    ensure!(pcm.iter().any(|s| s.abs()>0.00001), "Não foi possível realçar esta gravação.");
    let file = encode(root,&pcm,&log,false)?;
    let tx=db.unchecked_transaction()?;
    let saved = tx.execute("INSERT INTO voice_variants(example,original,enhanced)
        SELECT id,voice,?3 FROM examples WHERE id=?1 AND voice=?2
        ON CONFLICT(example) DO UPDATE SET original=excluded.original, enhanced=excluded.enhanced
        WHERE voice_variants.enhanced=?4",params![id,voice,file,cache.map(|(_,f)| f)]);
    if !matches!(saved,Ok(1)) {
        let _=fs::remove_file(&file);
        saved?;
        anyhow::bail!("O áudio mudou. Reabra o cartão.");
    }
    let card:String=tx.query_row("SELECT card FROM examples WHERE id=?",[id],|r|r.get(0))?;
    super::card_media::finish(tx,Some(&[card]))?;
    let file:String=db.query_row("SELECT enhanced FROM voice_variants WHERE example=?",[id],|r|r.get(0))?;
    Ok(json!({"mode":"enhanced","file":file}))
}

pub(crate) fn encode(root:&Path, pcm:&[f32], log:&str, pad:bool) -> Result<String> {
    let target = root.join("media").join(format!("{}.wav", Uuid::new_v4()));
    let mut file = fs::File::create_new(&target)?;
    if let Err(e) = file.write_all(&wave(pcm, gain(pcm, log),pad)) {
        drop(file);
        let _ = fs::remove_file(&target);
        return Err(e.into());
    }
    drop(file);
    // Use the same container as Android. Keep PCM if this FFmpeg lacks the AAC encoder.
    let compact=target.with_extension("m4a");
    let encoded=cmd("ffmpeg").args(["-nostdin","-v","error","-i"]).arg(&target)
        .args(["-vn","-map_metadata","-1","-c:a","aac","-profile:a","aac_low",
               "-ac","1","-ar","48000","-b:a","96k","-movflags","+faststart","-n"])
        .arg(&compact).output();
    if encoded.is_ok_and(|r|r.status.success()) && compact.metadata().is_ok_and(|m|m.len()>64){
        fs::remove_file(target)?;
        return Ok(compact.to_string_lossy().into_owned())
    }
    let _=fs::remove_file(compact);
    Ok(target.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dialogue_reduces_bass_while_preserving_timing() -> Result<()> {
        let path = std::env::temp_dir().join(format!("voice-{}.wav", Uuid::new_v4()));
        let status = cmd("ffmpeg").args(["-v","error","-f","lavfi","-i",
            "aevalsrc=0.1*sin(2*PI*45*t)+0.08*sin(2*PI*1200*t)|0.08*sin(2*PI*1200*t):s=48000:d=2"])
            .arg(&path).status()?;
        assert!(status.success());
        let (plain,_) = decode(&path,0,0.,2.,false,true,false)?;
        let (clean,_) = decode(&path,0,0.,2.,false,true,true)?;
        let _ = fs::remove_file(path);
        assert!(plain.len().abs_diff(clean.len()) < 10);
        let power = |samples: &[f32], hz:f64| {
            let (mut x, mut y)=(0.,0.);
            for (i,s) in samples.iter().enumerate() {
                let angle=std::f64::consts::TAU * hz * i as f64 / RATE as f64;
                x+=angle.cos()*(*s as f64);
                y+=angle.sin()*(*s as f64);
            }
            x.hypot(y)
        };
        let ratio = |s: &[f32]| power(s,1200.)/power(s,45.);
        let improvement=20.*(ratio(&clean)/ratio(&plain)).log10();
        println!("Dialogue test: {improvement:.1} dB");
        assert!(improvement>8. && power(&clean,1200.)>100.);
        Ok(())
    }

    #[test]
    fn margins_are_bounded_and_zero_can_be_explicit() -> Result<()> {
        let (at, len) = bounds(147.355, 153.153, false)?;
        assert!((at - 147.235).abs() < 1e-6 && (len - 6.078).abs() < 1e-6);
        assert_eq!(bounds(0., 90., false)?, (0., 90.));
        assert_eq!(bounds(1., 3., true)?, (1., 2.));
        assert_eq!(bounds(0.04, 1., false)?.0, 0.);
        assert!(bounds(0., 90.1, false).is_err());
        assert!(bounds(0., f64::NAN, false).is_err());
        Ok(())
    }

    #[test]
    fn constant_gain_respects_true_peak_and_silence() {
        let quiet = [0.02f32; 100];
        let g = gain(&quiet, "I: -30.8 LUFS\nPeak: -14.2 dBFS");
        assert!((20. * g.log10() - 12.3).abs() < 0.01);
        assert!(gain(&quiet, "I: -37 LUFS\nPeak: -2 dBFS") < 1.03);
        assert_eq!(gain(&[0.; 100], ""), 1.);
        assert!(gain(&quiet, "") > 1.);
        let wav = wave(&quiet, g,true);
        assert_eq!(wav.len(), 44 + 2 * (100 + RATE * 15 / 100));
        assert!(wav[44..44 + RATE / 10].iter().all(|v| *v == 0));
        assert!(wav[wav.len() - RATE / 5..].iter().all(|v| *v == 0));
    }

    // Explicit local diagnostic. It never modifies the input or the collection.
    #[test]
    #[ignore]
    fn render_local_sample() -> Result<()> {
        let folder = std::env::var("NAGI_QA_FOLDER")?;
        let source = std::env::var("NAGI_QA_SOURCE")?;
        let start = std::env::var("NAGI_QA_START")?.parse()?;
        let end = std::env::var("NAGI_QA_END")?.parse()?;
        let root = Path::new(&folder);
        fs::create_dir_all(root.join("media"))?;
        let result = extract(root, Path::new(&source), start, end, 0, false)?;
        println!("Sample: {result}");
        Ok(())
    }
}
