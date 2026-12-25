//! The words that say what is wanted and what is not, and why, in the desk's six languages.

use crate::script::Tongue;

/// What says that something is not to be, and what in a note says so in one way or another. Those in
/// Latin letters stand between spaces or after one.
pub(super) const FORBIDS: [&str; 15] = [
    "지 마",
    "지마",
    "지 말",
    "지말",
    "ないで",
    "别",
    "不要",
    " don t ",
    " do not ",
    " pas ",
    " jamais ",
    " nicht ",
    " kein ",
    " keine ",
    " keinen ",
];
pub(super) const DENIES: [&str; 57] = [
    "않",
    "안 ",
    "안함",
    "마",
    "말",
    "못",
    "없",
    "싫",
    "피하",
    "피함",
    "금지",
    "제외",
    "빼",
    "거부",
    "대신",
    "ない",
    "ません",
    "ぬ",
    "ず",
    "避",
    "禁",
    "嫌",
    "なし",
    "不",
    "别",
    "没",
    "无",
    "免",
    " no ",
    " not ",
    " n t ",
    " t ",
    " never ",
    " none ",
    " cannot ",
    " avoid",
    " without ",
    " except ",
    " dislike",
    " hate",
    " only ",
    " rather ",
    " instead ",
    " free ",
    " pas ",
    " sans ",
    " jamais ",
    " évite",
    " aucun",
    " déteste",
    " plus ",
    " nicht",
    " kein",
    " ohne ",
    " nie ",
    " nur ",
    "meid",
];

/// What says in a note that they want something of somebody.
pub(super) const WISHES: [&str; 23] = [
    "원함",
    "원하",
    "원해",
    "기를 바",
    "길 바",
    "싶",
    "야 함",
    "야 한",
    "ほしい",
    "欲しい",
    "たい",
    "望",
    "希望",
    "想",
    "要",
    " want",
    " would ",
    " should ",
    " veut",
    " souhait",
    " möcht",
    " will ",
    " soll",
];

/// What says in a note that they like something. It is a wish turned round only where the line itself says
/// nothing of the kind: "I like my coffee black, so don't add sugar".
pub(super) const TASTES: [&str; 20] = [
    "좋아",
    "선호",
    "즐기",
    "즐김",
    "好き",
    "好む",
    "好み",
    "喜欢",
    "偏好",
    " like",
    " love",
    " prefer",
    " enjoy",
    " aime",
    " adore",
    " préfère",
    " mag ",
    " lieb",
    " bevorzug",
    " gern",
];

/// What says it in another way, and may as well say what is so: of these a wish alone is turned round,
/// where it is about the same thing.
pub(super) const STOPS: [&str; 9] = [
    "빼 줘",
    "빼줘",
    "빼 주",
    "그만",
    "やめて",
    "いらない",
    "要らない",
    "不用",
    "不必",
];
/// The same as the first word but for a "please": "Never wake me", and not "I never eat meat".
pub(super) const OPENS: [&str; 8] = [
    "never", "no", "stop", "arrête", "arrêtez", "plus", "nie", "niemals",
];
pub(super) const PLEASE: [&str; 3] = ["please", "bitte", "stp"];
/// "Never book a hotel without breakfast" wants one.
pub(super) const WITHOUT: [&str; 9] = [
    "없는",
    "안 되는",
    "ない",
    "没有",
    " without ",
    " sans ",
    " ohne ",
    " unless ",
    " except ",
];

/// What joins a reason and what is wanted because of it. Those of Korean end a word, and those after two
/// spaces follow a mark. A word that joins two steps of one thing as well is none of them: "요약해서 보여
/// 주지 마" gives no reason.
pub(super) fn joins(tongue: Tongue) -> &'static [&'static str] {
    match tongue {
        Tongue::Korean => &[
            "니까 ",
            "라서 ",
            "편이라 ",
            "때문에 ",
            "거든 ",
            "는데 ",
            "은데 ",
            "인데 ",
        ],
        Tongue::Japanese => &["だから", "から ", "ので"],
        Tongue::Chinese => &["所以", "因为"],
        Tongue::Latin => &["  so ", " because "],
        Tongue::French => &[" donc ", " alors ", " parce que ", "  car "],
        Tongue::German => &[" deshalb ", " darum ", "  also ", " weil ", "  denn "],
    }
}
