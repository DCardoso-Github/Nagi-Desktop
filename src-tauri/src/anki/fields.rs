use super::highlight::focus;
use dom_query::Document;
use regex::Regex;
use std::sync::LazyLock;

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Mapping {
    pub mode: String,
    pub term: Option<usize>,
    pub reading: Option<usize>,
    pub definition: Option<usize>,
    pub examples: Vec<usize>,
    pub translation: Option<usize>,
    pub prompt: Option<usize>,
    pub word_audio: Option<usize>,
    pub audio: Option<usize>,
    pub image: Option<usize>,
}
fn key(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter(|x| x.is_alphanumeric())
        .collect()
}
impl Mapping {
    pub fn guess(model: &str, names: &[String]) -> Self {
        let keys = names.iter().map(|s| key(s)).collect::<Vec<_>>();
        let field = |list: &[&str]| list.iter().find_map(|a| keys.iter().position(|k| k == a));
        let grammar = field(&["文型", "grammar", "grammarpoint", "文法", "文法項目"]).is_some()
            || key(model).contains("kyoushi");
        let prompt = field(&["sentencefront"]);
        let mut term = field(&[
            "文型",
            "grammarpoint",
            "文法",
            "grammar",
            "vocabkanji",
            "expression",
            "vocabularykanji",
            "word",
            "vocabulary",
            "term",
            "kanji",
            "単語",
            "語彙",
            "見出し語",
            "front",
            "frente",
            "question",
            "pergunta",
            "texto",
            "text",
        ]);
        let mut examples = keys
            .iter()
            .enumerate()
            .filter_map(|(i, k)| {
                let base = k.trim_end_matches(|c: char| c.is_ascii_digit());
                matches!(
                    base,
                    "例文"
                        | "例"
                        | "例句"
                        | "sentence"
                        | "sentenceback"
                        | "sentkanji"
                        | "sentencekanji"
                        | "sentences"
                        | "example"
                        | "examples"
                        | "examplesentence"
                        | "japanesesentence"
                        | "frase"
                        | "exemplo"
                        | "文"
                )
                .then_some(i)
            })
            .collect::<Vec<_>>();
        let sentence_only = term.is_none() && !examples.is_empty();
        if sentence_only {
            term = examples.first().copied()
        }
        let definition = field(&[
            "意味",
            "vocabdef",
            "maindefinition",
            "definition",
            "meaning",
            "vocabularyenglish",
            "wordmeaning",
            "english",
            "translation",
            "explicação",
            "definição",
            "significado",
            "back",
            "verso",
            "answer",
            "resposta",
            "glossary",
            "selectiontext",
            "senteng",
            "versoextra",
            "backextra",
        ]);
        if examples.is_empty() && field(&["text", "texto"]) == term && term.is_some() {
            examples.push(term.unwrap())
        }
        let mode = if key(model) == "ankidroneinfo" || term.is_none() {
            "skip"
        } else if grammar {
            "grammar"
        } else if prompt.is_some() {
            "writing"
        } else if sentence_only {
            "sentence"
        } else {
            "context"
        };
        Self {
            term,
            definition,
            mode: mode.into(),
            examples,
            prompt,
            reading: field(&[
                "expressionreading",
                "vocabreading",
                "vocabfurigana",
                "vocabularykana",
                "kana",
                "reading",
                "読み方",
                "読み",
                "ふりがな",
                "よみ",
                "leitura",
                "expressionfurigana",
                "furigana",
            ]),
            translation: field(&[
                "senteng",
                "sentencetranslation",
                "sentenceenglish",
                "exampletranslation",
                "translation",
                "tradução",
                "訳",
                "例文1tl",
            ]),
            word_audio: field(&[
                "expressionaudio",
                "vocaudio",
                "vocabaudio",
                "vocabularyaudio",
                "wordaudio",
                "pronunciation",
                "単語音声",
                "発音",
                "audio",
                "áudio",
            ]),
            audio: field(&[
                "kankenaudio",
                "sentaudio",
                "sentenceaudio",
                "exampleaudio",
                "phraseaudio",
                "例文音声",
                "音声",
                "sentenceaudio1",
                "audio1",
            ]),
            image: field(&[
                "picture",
                "image",
                "screenshot",
                "画像",
                "imagem",
                "definitionpicture",
                "image1",
            ]),
        }
    }
    pub fn valid(&self, n: usize) -> bool {
        matches!(
            self.mode.as_str(),
            "context" | "grammar" | "writing" | "sentence" | "skip"
        ) && (self.mode == "skip" || self.term.is_some())
            && [
                self.term,
                self.definition,
                self.reading,
                self.translation,
                self.prompt,
                self.audio,
                self.word_audio,
                self.image,
            ]
            .into_iter()
            .flatten()
            .all(|i| i < n)
            && self.examples.len() <= n
            && self.examples.iter().all(|i| *i < n)
    }
}
static SOUND: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\[(sound|image):([^\]\r\n]+)\]").unwrap());
static RUBY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"([\p{Han}々〇ァ-ヿA-Za-z0-9０-９]+(?:[ぁ-ん]+[\p{Han}々〇ァ-ヿA-Za-z0-9０-９]+)*)\[([ぁ-ヿー・]+)(?:[,、，/\n ]+[^\]]*)?\]").unwrap()
});
static INDEX: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\[[0-9]+\]").unwrap());
static CLOZE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\{\{c\d+::([^{}]*?)(?:::[^{}]*)?\}\}").unwrap());
#[derive(Default, Clone, serde::Serialize, serde::Deserialize)]
pub struct Field {
    pub text: String,
    pub original: String,
    pub mark: String,
    pub sounds: Vec<String>,
    pub images: Vec<String>,
    pub kana: String,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub groups: std::collections::BTreeMap<u64, Field>,
}
fn clean(s: &str) -> String {
    s.replace(['\u{a0}', '\u{200b}'], " ")
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}
fn plain(s: &str) -> String {
    clean(&RUBY.replace_all(s, "$1"))
}
fn kana(s: &str) -> String {
    INDEX
        .replace_all(&RUBY.replace_all(s, "$2"), "")
        .replace([' ', '　', '\n'], "")
        .split(['＜', '(', '（', '・'])
        .next()
        .unwrap_or("")
        .to_string()
}
// Some VocabFurigana fields repeat the spelling or mark an incorrect
// pronunciation with ×. Only recover readings attested elsewhere in the note.
fn annotated_reading(term: &str, line: &str) -> Option<String> {
    static FURI: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"([\p{Han}々〇0-9]+)\[([ぁ-ヿー]+)\]").unwrap());
    let mut written = String::new();
    let mut spoken = String::new();
    let mut points = vec![(0, 0)];
    let mut end = 0;
    for cap in FURI
        .captures_iter(line)
        .map(Some)
        .chain(std::iter::once(None))
    {
        let stop = cap
            .as_ref()
            .map(|m| m.get(0).unwrap().start())
            .unwrap_or(line.len());
        for ch in line[end..stop].chars().filter(|c| !c.is_whitespace()) {
            written.push(ch);
            spoken.push(ch);
            points.push((written.len(), spoken.len()));
        }
        if let Some(m) = cap {
            written.push_str(&m[1]);
            spoken.push_str(&m[2]);
            points.push((written.len(), spoken.len()));
            end = m.get(0).unwrap().end();
        }
    }
    let i = written.find(term)?;
    let at = |k| points.iter().find(|p| p.0 == k).map(|p| p.1);
    Some(spoken[at(i)?..at(i + term.len())?].to_string())
}
// Keep the complete field for the original Anki note and its media manifest.
// Kiku uses the same positive ID in distinct fields, in arbitrary orders.
// Zero represents the part of the field outside of any explicit group.
fn parse(raw: &str) -> Field {
    let mut full = parse_part(raw);
    if !raw.to_ascii_lowercase().contains("data-group-id") {
        return full;
    }
    let doc = Document::fragment(raw);
    doc.select("script,style,iframe,object,embed,template,noscript")
        .remove();
    let mut groups = std::collections::BTreeMap::<u64, String>::new();
    for el in doc.select("[data-group-id]").iter() {
        let Some(id) = el
            .attr("data-group-id")
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|n| *n > 0)
        else {
            continue;
        };
        let part = groups.entry(id).or_default();
        if !part.is_empty() {
            part.push_str("<br>");
        }
        part.push_str(&el.html());
        el.remove();
    }
    if !groups.is_empty() {
        groups.insert(0, doc.html().to_string());
        full.groups = groups
            .into_iter()
            .map(|(i, s)| (i, parse_part(&s)))
            .collect();
    }
    full
}
fn parse_part(raw: &str) -> Field {
    let mut f = Field::default();
    if raw.is_empty() {
        return f;
    }
    let text = if raw.contains('<') || raw.contains('&') {
        let d = Document::fragment(raw);
        d.select("script,style,iframe,object,embed,template,noscript")
            .remove();
        for el in d.select("img[src]").iter() {
            if let Some(v) = el.attr("src") {
                f.images.push(v.trim().into());
            }
        }
        for el in d.select("audio[src],audio source[src]").iter() {
            if let Some(v) = el.attr("src") {
                f.sounds.push(v.trim().into());
            }
        }
        if raw.contains("<rt") {
            let r = Document::fragment(raw);
            for ruby in r.select("ruby").iter() {
                let k = ruby.select("rt").text();
                if !k.is_empty() {
                    ruby.set_text(&k);
                }
            }
            f.kana = kana(&r.text());
        }
        d.select("rt,rp").remove();
        for selector in ["u", "b,strong,mark"] {
            if let Some(el) = d.select(selector).iter().next() {
                f.mark = plain(&el.text());
                if !f.mark.is_empty() {
                    break;
                }
            }
        }
        d.formatted_text().to_string()
    } else {
        raw.to_string()
    };
    for m in SOUND.captures_iter(&text) {
        let list = if m[1].eq_ignore_ascii_case("sound") {
            &mut f.sounds
        } else {
            &mut f.images
        };
        list.push(m[2].trim().into());
    }
    let text = SOUND.replace_all(&text, "");
    if let Some(c) = CLOZE.captures(&text) {
        f.mark = c[1].trim().into()
    }
    let s = CLOZE.replace_all(&text, "$1");
    if s.contains('[') && f.kana.is_empty() {
        f.kana = kana(&s)
    }
    f.original = clean(&s);
    f.text = plain(&s);
    f
}
pub fn split(raw: &str) -> Vec<Field> {
    raw.split('\x1f').map(parse).collect()
}

#[derive(serde::Serialize)]
pub struct ContextLine {
    #[serde(skip)]
    pub group: u64,
    pub sentence: String,
    pub target: String,
    #[serde(rename = "offset16")]
    pub offset: usize,
    pub translation: String,
    pub voice: String,
    pub image: String,
    pub prompt: String,
    pub focus: String,
    pub start: usize,
}
#[derive(serde::Serialize)]
pub struct Lesson {
    pub related: String,
    pub term: String,
    pub reading: String,
    pub definition: String,
    pub word: String,
    pub examples: Vec<ContextLine>,
    pub bare: bool,
    pub level: String,
}
pub fn convert(names: &[String], fields: &[Field], map: &Mapping) -> Option<Lesson> {
    let blank = Field::default();
    let get = |i: Option<usize>| i.and_then(|i| fields.get(i)).unwrap_or(&blank);
    let named = |name: &str| get(names.iter().position(|v| v == name));
    let head = get(map.term);
    let grammar = map.mode == "grammar";
    let mut term = INDEX.replace_all(&head.text, "").trim().to_owned();
    if grammar {
        term = term
            .trim_start_matches(['・', '〜', '～', ' '])
            .split("文型：")
            .next()?
            .to_owned()
    }
    if map.mode == "sentence" && !head.mark.is_empty() {
        term = head.mark.clone()
    }
    if term.is_empty() {
        return None;
    }
    let r = get(map.reading);
    let mut reading = if !r.kana.is_empty() {
        r.kana.clone()
    } else if !r.text.is_empty() {
        kana(&r.text)
    } else if !head.kana.is_empty() {
        head.kana.clone()
    } else {
        term.clone()
    };
    let is_kana = |s: &str| !s.is_empty() && s.chars().all(|c| ('ぁ'..='ヿ').contains(&c));
    if !grammar && !is_kana(&reading) && names.iter().any(|v| v == "VocabFurigana") {
        let supplied =
            annotated_reading(&term, &named("SentFurigana").original).filter(|s| is_kana(s));
        let pitch = &named("VocabPitchPattern").text;
        if let Some(k) = supplied {
            reading = k;
        } else if is_kana(pitch) {
            reading = pitch.clone();
        }
    }
    let mut definition = get(map.definition).text.clone();
    if definition.is_empty() {
        definition = named("Glossary").text.clone()
    }
    let word = get(map.word_audio)
        .sounds
        .first()
        .cloned()
        .unwrap_or_default();
    let mut examples = vec![];
    let mut bare = false;
    let mut slots = vec![];
    for (j, i) in map
        .examples
        .iter()
        .enumerate()
        .map(|(j, i)| (j, Some(*i)))
        .chain(std::iter::once((0, None)))
    {
        let sentence = get(i);
        if sentence.groups.is_empty() {
            slots.push((j, i, 0));
        } else {
            slots.extend(sentence.groups.keys().rev().map(|&group| (j, i, group)));
        }
    }
    for (j, i, group) in slots {
        let part = |pos: Option<usize>| {
            let field = get(pos);
            if group == 0 && field.groups.is_empty() {
                field
            } else {
                field.groups.get(&group).unwrap_or(&blank)
            }
        };
        let p = part(map.prompt);
        let mut line = part(i).clone();
        if i.is_none() {
            if !examples.is_empty() {
                break;
            }
            if !p.text.is_empty() && !p.mark.is_empty() {
                line.text = p.text.replacen(&p.mark, &term, 1);
            } else {
                line.text = term.clone();
                bare = true
            }
        }
        if line.text.is_empty() {
            continue;
        }
        // Kyoushi contains a copied invitation in both ませんか and なくてもいい,
        // plus a misspelling of もかまわず. Keep untouched originals in anki_notes.
        if grammar && names.iter().any(|n| n == "JLPTレベル") {
            match (term.as_str(), line.text.as_str()) {
                ("なくてもいい", "コンサートのチケットをもらったんですが、一緒に見ませんか。") =>
                {
                    continue;
                }
                ("もかまわず", "父は服が汚れるのもかまらず、公園で犬と遊んでいる。") => {
                    line.text = line.text.replace("もかまらず", "もかまわず")
                }
                _ => {}
            }
        }
        let (target, offset) = focus(&line.text, &line.mark, &term, grammar);
        let (focus, start) = focus(&p.text, &p.mark, &reading, false);
        let pair = |base: Option<usize>| {
            let first = part(base);
            if j == 0 {
                return first;
            }
            let Some(name) = base.and_then(|b| names.get(b)) else {
                return &blank;
            };
            if name.contains('1') {
                let next = name.replacen('1', &(j + 1).to_string(), 1);
                return part(names.iter().position(|k| *k == next));
            }
            &blank
        };
        let tr = pair(map.translation);
        let translation = if map.translation == map.definition {
            String::new()
        } else {
            tr.text.clone()
        };
        let voice = pair(map.audio)
            .sounds
            .first()
            .or_else(|| part(map.audio).sounds.get(j))
            .or(line.sounds.first())
            .cloned()
            .unwrap_or_default();
        let image = pair(map.image)
            .images
            .first()
            .or(line.images.first())
            .or_else(|| part(map.image).images.first())
            .cloned()
            .unwrap_or_default();
        examples.push(ContextLine {
            group,
            sentence: line.text,
            target,
            offset,
            translation,
            voice,
            image,
            prompt: p.text.clone(),
            focus,
            start,
        });
    }
    let related = names
        .iter()
        .zip(fields)
        .filter(|(name, _)| {
            matches!(
                key(name).as_str(),
                "relatedexpression" | "relatedexpressions" | "関連語" | "関連表現"
            )
        })
        .map(|(_, f)| f.text.as_str())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("、");
    Some(Lesson {
        related,
        term,
        reading,
        definition,
        word,
        examples,
        bare,
        level: named("JLPTレベル").text.clone(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn html_cloze_readings_and_offsets() {
        let f = parse(
            r#"<script>bad()</script>🗾<b> 食[た]べた </b><br>日本&amp;語<img src='駅.png'>[sound:a.webm]"#,
        );
        assert_eq!(f.mark, "食べた");
        assert!(!f.text.contains("bad"));
        assert!(f.text.contains("日本&語"));
        assert_eq!(f.images, ["駅.png"]);
        assert_eq!(f.sounds, ["a.webm"]);
        assert_eq!(focus(&f.text, &f.mark, "食べる", false).1, 3);
        assert_eq!(parse("彼は{{c1::先生::しごと}}。").mark, "先生");
        assert_eq!(kana("食[た]べ 物[もの]"), "たべもの");
        assert_eq!(kana("振る舞[ふるま]う"), "ふるまう");
        assert_eq!(kana("合コン[ごうこん]"), "ごうこん");
        assert_eq!(kana("悪[わる]い[2]"), "わるい");
        assert_eq!(
            annotated_reading("潜る", "海[うみ]に潜[もぐ]ると").as_deref(),
            Some("もぐる")
        );
        assert_eq!(
            annotated_reading("胸が一杯になる", "彼の胸[むね]が 一杯[いっぱい]になる。").as_deref(),
            Some("むねがいっぱいになる")
        );
        assert_eq!(kana("外食[がいしょく] (する)"), "がいしょく");
        assert_eq!(parse("行[い<br>ゆ]き 違[ちが]い").kana, "いきちがい");
        assert_eq!(parse("<ruby>海<rt>うみ</rt></ruby>").kana, "うみ");
        assert_eq!(
            focus("仕事を余儀なくされた。", "", "を余儀なくされる", true).0,
            "を余儀なくされた"
        );
    }
}
