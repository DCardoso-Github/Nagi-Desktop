//! The display string is never normalized to calculate a position. Keep exact
//! byte slices here and convert to WebView UTF-16 offsets just once.
use regex::Regex;
use std::sync::LazyLock;

static NOTES: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"（[^（）]*）|\([^()]*\)").unwrap());

// Endings of dictionary forms. Include productive negative and polite forms,
// irregular auxiliaries and both verb classes for ambiguous -ru stems.
const ENDINGS: &[(&str, &str)] = &[
    ("くる", "きました きます きた きて こない こなかった こよう"),
    ("来る", "来ました 来ます 来た 来て 来ない 来なかった 来よう"),
    ("行く", "行って 行った"),
    ("いく", "いって いった"),
    (
        "する",
        "しました します した して しない しなかった しよう しません しましょう",
    ),
    (
        "う",
        "いません いました います いましょう った って わない おう",
    ),
    (
        "く",
        "きません きました きます きましょう いた いて かない こう",
    ),
    ("ぐ", "ぎません ぎました ぎます いだ いで がない ごう"),
    (
        "す",
        "しません しました します した して さない そう された",
    ),
    ("つ", "ちません ちました ちます った って たない とう"),
    ("ぬ", "にません にました にます んだ んで なない のう"),
    ("ぶ", "びません びました びます んだ んで ばない ぼう"),
    ("む", "みません みました みます んだ んで まない もう"),
    (
        "る",
        "りません りました ります りましょう った って らない ろう れない ません ました ます ましょう なかった ない た て よう",
    ),
];

// These apply to grammatical labels only. A complete ending can have a
// different polite form from an isolated adjective or verb ending.
const AUX: &[(&str, &str)] = &[
    ("なければならない", "なければなりません なきゃいけない"),
    ("わない", "いません"),
    ("らない", "りません"),
    ("まない", "みません"),
    ("ばない", "びません"),
    ("しない", "しません"),
    ("ではない", "じゃない じゃありません ではありません"),
    ("がない", "がありません"),
    ("はない", "はありません"),
    ("もない", "もありません"),
    ("ない", "ません なかった なくて なく"),
    ("ですか", "でしたか"),
    ("だった", "でした"),
    ("だろう", "でしょう"),
    ("です", "でした だ な に"),
    ("だ", "です でした だった な で"),
    ("い", "くて かった く そう"),
    (
        "ている",
        "ていた てる てた ておりません ていました ています",
    ),
    ("ては", "ちゃ"),
    ("てしまう", "ちゃった ちゃう ちゃって"),
    ("でしまう", "じゃった じゃう じゃって"),
    ("がある", "がありそう があった がありました があります"),
    ("して", "した"),
    ("じて", "じた"),
];

// Only expand the specific constructions that license an omitted particle,
// a contraction, or a different spelling. No fuzzy substring matching.
const VARIANTS: &[(&str, &str)] = &[
    ("以上は", "以上"),
    (
        "かいがあって",
        "かいがあった がいがある 甲斐がある 甲斐があった",
    ),
    ("末に", "末"),
    ("そうにない", "そうもない"),
    ("たものではない", "たもんじゃない"),
    ("てこのかた", "このかた"),
    (
        "てはいられない",
        "てられない てちゃいられない ちゃいられない",
    ),
    ("までして", "までする"),
    ("というものではない", "というものでもない ってものじゃない"),
    ("とかで", "とか"),
    ("に応えて", "にお応えして に応える に応えた"),
    ("ぶる", "ぶっちゃって"),
    ("にも関わらず", "にもかかわらず にも拘わらず"),
    ("ぬきにして", "抜きにして"),
    ("ぬきで", "抜きで"),
    ("ぬく", "抜く"),
    ("の上では", "上では 上で 上"),
    ("のもとで", "のもとに の下で の下に"),
    ("はともかくとして", "はともかく"),
    ("もかまわず", "も構わず"),
    ("ものか", "もんか"),
    ("ものだから", "ものですから もんだから"),
    ("ものなら", "もんなら"),
    ("をめぐって", "をめぐり を巡って を巡り"),
    ("ことがある", "こともある"),
    ("させてください", "せてください"),
    ("すぎる", "すぎ 過ぎる"),
    ("たらいいですか", "たらいい"),
    ("たらどうですか", "たらどう たら だらどう だら"),
    ("て", "で"),
    ("ていく", "て行く"),
    ("ようになる", "なくなる"),
    ("がいちばん", "が一番"),
    ("が欲しい", "欲しい"),
    ("てもいいですか", "てもいい"),
    ("なくてもいい", "なくていい"),
    ("はどうですか", "はどう どう"),
    ("をください", "ください"),
    ("がきっかけで", "をきっかけに がきっかけに をきっかけとして"),
    ("きる", "切る"),
    ("くらい", "ぐらい"),
    ("最中に", "最中"),
    ("際に", "際(に) 際（に） 際"),
    ("ために", "ため"),
    ("て済む", "て済ませる"),
    ("てはいけないから", "てはいけない"),
    (
        "ても構わない",
        "ても）構いません ても)構いません てもかまわない",
    ),
    ("ごとき", "如き"),
    ("ごとく", "如く"),
    ("ごとし", "如し"),
    ("た弾みに", "た弾みで"),
    ("た拍子に", "た拍子で の拍子で の拍子に"),
    ("たまでだ", "たまで"),
    ("尽くす", "つくす"),
    ("ではあるまいし", "じゃあるまいし"),
    ("てまえ", "手前"),
    ("と相まって", "が相まって"),
    ("ところを", "ところ"),
    ("ともなると", "となると"),
    ("なくしては", "なくして"),
    ("なりに", "なりの"),
    ("にはあたらない", "には当たらない に当たらない にあたらない"),
    ("には及ばない", "及ばない"),
    ("も同然だ", "同然だ"),
    ("ゆえに", "ゆえ 故に"),
    ("を兼ねて", "も兼ねて"),
    ("んばかりに", "んばかりだ んばかりの"),
    ("すぎです", "すぎ 過ぎです"),
];

#[derive(Default)]
struct Hit {
    start: usize,
    len: usize,
}

impl Hit {
    fn consider(&mut self, sentence: &str, form: &str) {
        if form.len() > self.len
            && let Some(start) = sentence.find(form)
        {
            *self = Self {
                start,
                len: form.len(),
            };
        }
    }
    fn inflect(&mut self, s: &str, form: &str, grammar: bool) {
        self.consider(s, form);
        if form.chars().count() < 2 {
            return;
        }
        for &(ending, suffixes) in ENDINGS.iter().chain(if grammar { AUX } else { &[] }) {
            let Some(stem) = form.strip_suffix(ending) else {
                continue;
            };
            if stem.is_empty()
                && !matches!(
                    ending,
                    "来る"
                        | "くる"
                        | "する"
                        | "行く"
                        | "いく"
                        | "ている"
                        | "てしまう"
                        | "でしまう"
                        | "なければならない"
                        | "ては"
                )
            {
                continue;
            }
            if !s.contains(stem) {
                continue;
            }
            for suffix in suffixes.split_ascii_whitespace() {
                self.consider(s, &format!("{stem}{suffix}"));
            }
        }
    }
    fn grammar(&mut self, s: &str, part: &str) {
        self.inflect(s, part, true);
        if let Some(rest) = part.strip_prefix('て') {
            self.inflect(s, &format!("で{rest}"), true);
        }
        if let Some(rest) = part.strip_prefix('た') {
            self.inflect(s, &format!("だ{rest}"), true);
        }
        if let Some(rest) = part.strip_prefix("よう")
            && matches!(
                rest,
                "としている" | "と思う" | "と思っている" | "が" | "と" | "にも"
            )
        {
            for kana in "おこごそとのぼもろ".chars() {
                self.inflect(s, &format!("{kana}う{rest}"), true);
            }
        }
        for &(_, variants) in VARIANTS.iter().filter(|(key, _)| *key == part) {
            for variant in variants.split_ascii_whitespace() {
                self.inflect(s, variant, true);
                if let Some(rest) = variant.strip_prefix('て') {
                    self.inflect(s, &format!("で{rest}"), true);
                }
            }
        }
    }
}

pub(super) fn focus(s: &str, mark: &str, term: &str, grammar: bool) -> (String, usize) {
    if s.is_empty() {
        return Default::default();
    }
    let mut hit = Hit::default();
    hit.consider(s, mark);
    if hit.len == 0 {
        hit.consider(s, term);
    }
    if hit.len == 0 && grammar {
        let base = NOTES.replace_all(term, "");
        let base = base.split('（').next().unwrap_or(&base);
        for alt in base.split(['/', '／', '・']) {
            let alt = alt.trim_matches(['〜', '～', ' ', '？', '?']);
            if alt == "たら〜たで" {
                static REPEATED: LazyLock<Regex> = LazyLock::new(|| {
                    Regex::new(r"(?:たら|だら|なら)[^、。！？\s]{1,12}?[ただ]?で").unwrap()
                });
                if let Some(m) = REPEATED.find(s) {
                    hit.consider(s, m.as_str());
                }
            }
            if alt.contains(['〜', '～', '…', '+', '＋']) {
                for part in alt.split(['〜', '～', '…', '+', '＋']).map(str::trim) {
                    let mut anchor = Hit::default();
                    anchor.grammar(s, part);
                    if anchor.len > 0 {
                        if anchor.len > hit.len {
                            hit = anchor;
                        }
                        break;
                    }
                }
            } else {
                hit.grammar(s, alt);
            }
        }
    } else if hit.len == 0 && term.chars().any(|c| ('一'..='鿿').contains(&c)) {
        hit.inflect(s, term, false);
    }
    (
        s[hit.start..hit.start + hit.len].to_owned(),
        s[..hit.start].encode_utf16().count(),
    )
}

#[cfg(test)]
mod tests {
    use super::focus;

    #[test]
    fn inflections_and_spelling_variants() {
        for (term, sentence, target) in [
            ("ようと思う", "少し休もうと思います。", "もうと思います"),
            ("にも関わらず", "雨にもかかわらず行った。", "にもかかわらず"),
            (
                "てはいけない",
                "ここで泳いではいけません。",
                "ではいけません",
            ),
            ("ぬきにして / 〜ぬきで", "冗談抜きで。", "抜きで"),
            ("たらどうですか", "ちょっと休んだら？", "だら"),
            (
                "ている場合じゃない",
                "遊んでいる場合じゃない。",
                "でいる場合じゃない",
            ),
            ("ないで済む / 〜ずに済む", "払わずに済んだ。", "ずに済んだ"),
            ("ものだから", "急いでいたものですから。", "ものですから"),
            ("しか〜ない", "少ししかありません。", "しか"),
            (
                "にはあたらない",
                "驚くには当たりません。",
                "には当たりません",
            ),
            ("たら〜たで", "暇なら暇で困る。", "なら暇で"),
            ("（自動詞）ている", "服が汚れてる。", "てる"),
            ("込む", "話し込んでしまった。", "込んで"),
        ] {
            let (actual, offset) = focus(sentence, "", term, true);
            assert_eq!(actual, target, "{term}");
            assert_eq!(
                offset,
                sentence[..sentence.find(target).unwrap()]
                    .encode_utf16()
                    .count()
            );
        }
    }

    #[test]
    fn writing_and_explicit_anchors() {
        assert_eq!(
            focus("🌏月は地球のまわりを回っています。", "", "回る", false),
            ("回って".into(), 11)
        );
        assert_eq!(
            focus("回る前に回って。", "回って", "回る", false),
            ("回って".into(), 4)
        );
        assert_eq!(
            focus("彼は行きました。", "", "回る", false),
            Default::default()
        );
        assert_eq!(
            focus("一緒に見ませんか。", "", "なくてもいい", true),
            Default::default()
        );
        assert_eq!(
            focus("見せてください。", "", "てもいいですか", true),
            Default::default()
        );
    }
}
