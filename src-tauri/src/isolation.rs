//! Stereo mid/side mask, exclusively for a short, user-selected phrase.
//! Keep a soft floor on off-axis voices. No source file is ever replaced.
use super::media::cmd;
use super::speech::{bounds, center_available};
use anyhow::{Result, ensure};
use std::{f32::consts::PI, path::Path};
const N: usize = 512;
type Bins = [(f32, f32); N];

// Radix-2 transform with the same grid for analysis and synthesis.
fn transform(x: &mut Bins, inverse: bool) {
    for i in 0..N {
        let j = i.reverse_bits() >> (usize::BITS - N.ilog2());
        if j > i {
            x.swap(i, j)
        }
    }
    let mut width = 2;
    while width <= N {
        let step = (if inverse { 2. } else { -2. }) * PI / width as f32;
        let (sin, cos) = step.sin_cos();
        for pair in x.chunks_exact_mut(width) {
            let (mut r, mut i) = (1., 0.);
            let (left, right) = pair.split_at_mut(width / 2);
            for (a, b) in left.iter_mut().zip(right) {
                let (re, im) = (r * b.0 - i * b.1, r * b.1 + i * b.0);
                *b = (a.0 - re, a.1 - im);
                *a = (a.0 + re, a.1 + im);
                (r, i) = (r * cos - i * sin, r * sin + i * cos);
            }
        }
        width *= 2;
    }
}
fn separate(input: &[[f32; 2]]) -> Vec<f32> {
    let window: [f32; N] = std::array::from_fn(|i| (PI * (i as f32 + 0.5) / N as f32).sin());
    let mut output = vec![0.; input.len()];
    let mut prior = [1.; N / 2 + 1];
    for center in (0..input.len() + N / 2).step_by(N / 2) {
        let mut mid = [(0., 0.); N];
        let mut side = mid;
        for j in 0..N {
            if let Some([l, r]) = input.get((center + j).wrapping_sub(N / 2)) {
                mid[j].0 = (l + r) * 0.5 * window[j];
                side[j].0 = (l - r) * 0.5 * window[j];
            }
        }
        transform(&mut mid, false);
        transform(&mut side, false);
        let power = |(r, i): (f32, f32)| r * r + i * i;
        for k in 0..=N / 2 {
            let zone = k.saturating_sub(1)..=(k + 1).min(N / 2);
            let m = zone.clone().map(|j| power(mid[j])).sum::<f32>();
            let s = zone.map(|j| power(side[j])).sum::<f32>();
            let weight = 0.28 + 0.72 * (m + 1e-12) / (m + 4. * s + 1e-12);
            prior[k] = 0.8 * weight + 0.2 * prior[k];
        }
        for (i, (re, im)) in mid.iter_mut().enumerate() {
            let w = prior[i.min(N - i)];
            *re *= w;
            *im *= w;
        }
        transform(&mut mid, true);
        for j in 0..N {
            if let Some(out) = output.get_mut((center + j).wrapping_sub(N / 2)) {
                *out += mid[j].0 * window[j] / N as f32
            }
        }
    }
    output
}
pub fn render(
    input: &Path,
    start: f64,
    end: f64,
    track: u64,
    exact: bool,
) -> Result<(Vec<f32>, String)> {
    let (at, length) = bounds(start, end, exact)?;
    ensure!(
        length <= 30.,
        "Selecione até 30 segundos para testar o isolamento."
    );
    let mix = if center_available(input, track) {
        "pan=stereo|FL=0.88*FC+0.12*FL|FR=0.88*FC+0.12*FR"
    } else {
        "aformat=channel_layouts=stereo"
    };
    let raw = cmd("ffmpeg")
        .args(["-nostdin", "-v", "error", "-ss", &at.to_string(), "-i"])
        .arg(input)
        .args([
            "-map",
            &format!("0:a:{track}"),
            "-vn",
            "-t",
            &length.to_string(),
            "-af",
            mix,
            "-ar",
            "24000",
            "-ac",
            "2",
            "-f",
            "f32le",
            "pipe:1",
        ])
        .output()?;
    ensure!(
        raw.status.success() && (8..=30 * 24000 * 8).contains(&raw.stdout.len()),
        "Não foi possível isolar este trecho."
    );
    let frames: Vec<[f32; 2]> = raw
        .stdout
        .chunks_exact(8)
        .map(|b| {
            [
                f32::from_le_bytes(b[..4].try_into().unwrap()),
                f32::from_le_bytes(b[4..].try_into().unwrap()),
            ]
        })
        .collect();
    let result = separate(&frames);
    ensure!(
        result.iter().all(|s| s.is_finite()) && result.iter().any(|s| s.abs() > 0.00001),
        "O canal central está sem fala audível. Use o original."
    );
    Ok((result, String::new()))
}

#[test]
fn preserves_quiet_center_and_edges_and_attenuates_side() {
    let mid = |n: usize| 0.003 * (2. * PI * 12. * n as f32 / N as f32).sin() + 0.0001;
    let pure: Vec<_> = (0..6007).map(|n| [mid(n), mid(n)]).collect();
    let original = separate(&pure);
    assert_eq!(original.len(), pure.len());
    assert!(
        original
            .iter()
            .enumerate()
            .all(|(i, s)| (s - mid(i)).abs() < 0.000001)
    );
    let mixed: Vec<_> = (0..6007)
        .map(|i| {
            [
                mid(i) + 0.04 * (2. * PI * 40. * i as f32 / N as f32).sin(),
                mid(i),
            ]
        })
        .collect();
    let clean = separate(&mixed);
    let energy = |k: f32| {
        clean
            .iter()
            .enumerate()
            .map(|(i, s)| s * (2. * PI * k * i as f32 / N as f32).sin())
            .sum::<f32>()
            .abs()
    };
    assert!(energy(12.) > 8. && energy(40.) < 29.);
}
