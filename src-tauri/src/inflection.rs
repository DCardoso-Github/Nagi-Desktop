//! Bounded reverse conjugation. Only a dictionary hit becomes a displayed result.
use std::{collections::HashSet, sync::LazyLock};

struct Rule {
    from: &'static str,
    to: &'static str,
    suffix: &'static str,
    replacement: &'static str,
    whole: bool,
}

static RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    let mut rules = Vec::new();
    for line in include_str!("japanese.rules").lines() {
        if line.starts_with('#') || line.trim().is_empty() {
            continue;
        }
        let fields: Vec<_> = line.split_whitespace().collect();
        for suffix in fields[2].split('|') {
            for replacement in fields[3].split('|') {
                rules.push(Rule {
                    from: fields[0],
                    to: fields[1],
                    suffix: if suffix == "-" { "" } else { suffix },
                    replacement: if replacement == "-" { "" } else { replacement },
                    whole: fields.get(4) == Some(&"="),
                });
            }
        }
    }
    rules
});

pub fn variants(surface: &str) -> Vec<String> {
    let mut out = vec![surface.to_owned()];
    let kana: String = surface
        .chars()
        .map(|c| match c {
            'ァ'..='ヶ' => char::from_u32(c as u32 - 0x60).unwrap(),
            _ => c,
        })
        .collect();
    let mut queue = vec![(surface.to_owned(), "", 0)];
    if kana != surface {
        out.push(kana.clone());
        queue.push((kana, "", 0));
    }
    let mut seen = HashSet::new();
    let mut i = 0;
    while i < queue.len() {
        let (word, state, depth) = queue[i].clone();
        i += 1;
        if depth >= 7 || state == "done" {
            continue;
        }
        for r in RULES.iter() {
            let applicable = if state.is_empty() {
                !r.from.starts_with('_')
            } else {
                state == r.from
            };
            if !applicable {
                continue;
            }
            let Some(stem) = word.strip_suffix(r.suffix) else {
                continue;
            };
            if stem.is_empty() && !r.whole {
                continue;
            }
            let next = format!("{stem}{}", r.replacement);
            if !seen.insert((next.clone(), r.to)) {
                continue;
            }
            if !r.to.starts_with('_') && !out.contains(&next) {
                out.push(next.clone());
            }
            queue.push((next, r.to, depth + 1));
            if queue.len() >= 48 {
                return out;
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chained_forms_and_original_spelling() {
        for (surface, term) in [
            ("書かせられませんでした", "書く"),
            ("読んでいました", "読む"),
            ("食べちゃった", "食べる"),
            ("来なかった", "来る"),
            ("勉強しなかった", "勉強する"),
            ("チェックしました", "チェックする"),
            ("高くなかった", "高い"),
            ("ショウライ", "しょうらい"),
            ("食べたくなかった", "食べる"),
            ("行ってきました", "行く"),
        ] {
            let forms = variants(surface);
            assert_eq!(forms[0], surface);
            assert!(forms.iter().any(|v| v == term), "{surface}: {forms:?}");
        }
        assert!(!variants("読みました").contains(&"読み".to_string()));
        assert_eq!(variants("た"), ["た"]);
    }
}
