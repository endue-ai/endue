//! Which commands bear on a line, and each as the tool a turn names (ADR 0495), in any of the desk's six languages, with no model:
//! the line's words against each command's id, its titles in every language its app speaks, its
//! keywords and its description. Latin words match by stem, and partly by a shared beginning;
//! Korean, Japanese and Chinese by pairs of characters, which need no dictionary. A word counts
//! most in the title, the keywords or the id, least in the description; the score is the sum over
//! the line's words, though a turn's word for the computer is not one of them for the app of that
//! name (`computer`). What Eris ran for a like line before, and it worked, counts too.

use std::collections::{HashMap, HashSet};

use desk_brain::ToolDefinition;
use desk_bridge::{CommandInfo, MemoryEntry, MemoryKind};
use serde_json::json;

use crate::agent_tools_group::COMPUTER;
use crate::core_tools::tool_name;
use crate::handler::Core;

mod computer;
mod turn;

/// What a word earns where it names the command, and where it only describes it.
const NAMED: u32 = 3;
const DESCRIBED: u32 = 1;
/// A word met whole, and met by its beginning.
const WHOLE: u32 = 2;
const PART: u32 = 1;
/// What a command earns when it worked for a like line, and how many like turns are read.
const WORKED: u32 = 6;
const LIKE_TURNS: usize = 5;
/// The share of the line's words a turn shares to be like it, in percent.
const LIKE: usize = 50;
/// The shortest beginning that counts as part of a word.
const PART_MIN: usize = 4;
/// Words that say nothing of a command.
const STOP: &[&str] = &[
    "a", "an", "the", "to", "of", "in", "on", "at", "for", "and", "or", "my", "me", "it", "is",
    "be", "with", "please", "can", "you", "what", "how", "this", "that", "i", "le", "la", "les",
    "de", "des", "du", "un", "une", "et", "mon", "ma", "mes", "der", "die", "das", "und", "ein",
    "eine", "zu", "mit", "mein", "meine", "bitte",
];
/// Endings taken off a Latin word, longest first.
const ENDINGS: &[&str] = &[
    "ations", "ation", "ings", "ing", "ies", "ied", "ers", "er", "es", "ed", "ly", "en", "s", "e",
];

/// The words of `text` as the ranking compares them: Latin words lowercased and stemmed, runs of
/// Korean, Japanese or Chinese as pairs of characters; each once. A lone wide character pairs
/// with its neighbours across a space, as "앱 꺼 줘" is said for "앱 꺼줘" (ADR 0885).
pub(crate) fn terms(text: &str) -> Vec<String> {
    let mut terms = Vec::new();
    let mut word = String::new();
    let mut wide: Vec<char> = Vec::new();
    let mut near: Near = None;
    for c in text.chars().chain(std::iter::once(' ')) {
        if is_wide(c) {
            if !word.is_empty() {
                near = None;
            }
            flush_word(&mut word, &mut terms);
            wide.push(c);
        } else if c.is_alphanumeric() {
            flush_wide(&mut wide, &mut terms, &mut near);
            near = None;
            word.extend(c.to_lowercase());
        } else {
            flush_word(&mut word, &mut terms);
            flush_wide(&mut wide, &mut terms, &mut near);
            if !c.is_whitespace() {
                near = None;
            }
        }
    }
    let mut seen = HashSet::new();
    terms.retain(|t| seen.insert(t.clone()));
    terms
}

fn flush_word(word: &mut String, terms: &mut Vec<String>) {
    if !word.is_empty() && !STOP.contains(&word.as_str()) {
        terms.push(stem(word));
    }
    word.clear();
}

/// The last character of the wide run before a space, and whether it stood alone.
type Near = Option<(char, bool)>;

/// A run of wide characters as its pairs; one character alone says too little, so two such
/// characters side by side across a space pair ("꺼 줘" is "꺼줘", `near`). A lone character after
/// a longer run stays out: "보여 줘" would pair "여줘" with every line that ends so.
fn flush_wide(wide: &mut Vec<char>, terms: &mut Vec<String>, near: &mut Near) {
    let (Some(&first), Some(&last)) = (wide.first(), wide.last()) else {
        return;
    };
    let lone = wide.len() == 1;
    if let Some((before, true)) = *near
        && lone
    {
        terms.push([before, first].iter().collect());
    }
    terms.extend(wide.windows(2).map(|pair| pair.iter().collect::<String>()));
    *near = Some((last, lone));
    wide.clear();
}

fn stem(word: &str) -> String {
    let length = word.chars().count();
    for ending in ENDINGS {
        if word.ends_with(ending) && length - ending.chars().count() >= 3 {
            return word[..word.len() - ending.len()].to_owned();
        }
    }
    word.to_owned()
}

/// Hangul, kana and CJK ideographs: scripts written without spaces between words, or with
/// particles joined to them.
fn is_wide(c: char) -> bool {
    matches!(u32::from(c),
        0x1100..=0x11FF | 0x3040..=0x30FF | 0x3130..=0x318F | 0x3400..=0x4DBF
        | 0x4E00..=0x9FFF | 0xAC00..=0xD7A3 | 0xF900..=0xFAFF)
}

/// How one term of the line meets one term of a command.
fn meets(asked: &str, has: &str) -> u32 {
    if asked == has {
        return WHOLE;
    }
    // Most pairs end here: what begins otherwise shares nothing.
    if asked.chars().next() != has.chars().next() {
        return 0;
    }
    let latin = |t: &str| t.chars().all(|c| !is_wide(c));
    if !latin(asked) || !latin(has) {
        return 0;
    }
    let shared = asked
        .chars()
        .zip(has.chars())
        .take_while(|(a, b)| a == b)
        .count();
    let shorter = asked.chars().count().min(has.chars().count());
    if shared >= PART_MIN && shared * 4 >= shorter * 3 {
        PART
    } else {
        0
    }
}

/// Spoken equivalents for actions whose short names use a different verb or script.
/// These words affect discovery only. The registry still supplies all eligible commands.
fn spoken_names(id: &str) -> &'static str {
    match id {
        "desk.calendar.save" => "reschedule postpone move appointment o'clock 일정 변경 미뤄 옮겨",
        "desk.settings.get" => "long stay 몇 초 얼마나 오래",
        "endue.computer.apps" => "installed which app called 설치된 앱 무슨 앱 찾아",
        "endue.computer.control" => {
            "expand collapse increase decrease stepper slider 펼쳐 접어 올려 내려 하나 더"
        }
        "endue.computer.look" => "foreground front window screen visible 앞쪽 화면 보고",
        "endue.computer.menu" => "menu bar item 메뉴 메뉴바 메뉴에서",
        "endue.computer.page" => {
            "page article site browser chrome summarize translate what does it say 페이지 이 글 기사 \
             사이트 브라우저 크롬 요약 번역 뭐라고"
        }
        "endue.computer.place" => "arrange tile left right halves 나란히 왼쪽 오른쪽",
        "endue.computer.plan" => {
            "several all every windows steps at once 여러 모두 전부 한꺼번에 한번에 창 다 닫아 \
             모든 창"
        }
        "endue.computer.quit" => {
            "quit exit terminate close app 종료 꺼줘 앱 꺼 앱 닫아 앱 끄기 終了 退出 关闭 quitter \
             fermer beenden schließen"
        }
        "endue.computer.read" => "ocr text words written on screen 글자 글씨 적힌 써 있는 읽어",
        "endue.computer.steps" => {
            "press click tap button fill form 눌러 누르고 클릭 버튼 단추 입력하고 적고 채워 골라 선택 \
             押して 入力して 点击 填写 appuie remplis drück fülle"
        }
        "endue.computer.type" => "dictate enter text 입력 적어 써줘 이라고 라고 타이핑",
        "endue.computer.wait" => {
            "until appears loads finishes done 나타날 때까지 기다려 뜨면 끝나면 다 되면"
        }
        "endue.computer.zoom" => "closer magnify enlarge small 확대 크게 자세히 작은 글씨",
        "endue.computer.do" => {
            "tab browser navigate playback next previous 다음 이전 재생 음악 탭을 페이지로 가 줘"
        }
        "endue.explorer.read" => "say 뭐라고 적혀",
        "endue.notes.list" => "최근 메모 보여",
        "endue.terminal.run" => "shell command dependencies install 패키지 의존성 설치 터미널 실행",
        "endue.system.keep-awake" => "안 자게 잠들지 않게",
        "endue.system.lock" => "lock screen 잠가 잠금 잠궈",
        "endue.system.restart" => "reboot 재부팅 다시 시작 껐다 켜 重启",
        "endue.system.shut-down" => {
            "power turn off 꺼줘 끄기 전원 電源を切って 关掉 schalte aus herunterfahren"
        }
        "endue.system.sleep" => "재워 잠재워 절전",
        "endue.system.volume" => "quieter louder sound 소리 음량 볼륨 줄여 높여",
        "endue.system.wifi" => "wireless wifi 와이파이 무선랜",
        _ => "",
    }
}

/// A command's words, ready to be met.
pub(crate) struct Said {
    named: Vec<String>,
    described: Vec<String>,
}

impl Said {
    /// `info` and `words`, what its app's manifest and messages call it.
    pub(crate) fn of(info: &CommandInfo, words: &[String]) -> Self {
        let mut named = terms(&info.id.replace(['.', '-'], " "));
        named.extend(terms(&info.title));
        let spoken = spoken_names(&info.id);
        if !spoken.is_empty() {
            named.extend(terms(spoken));
        }
        for more in words.iter().chain(info.keywords.iter().flatten()) {
            named.extend(terms(more));
        }
        let described = info.description.as_deref().map(terms).unwrap_or_default();
        Self { named, described }
    }

    /// The command's score for the line's `terms`: for each, the best it meets, summed.
    pub(crate) fn score(&self, asked: &[String]) -> u32 {
        asked
            .iter()
            .map(|term| {
                let best = |terms: &[String], weight: u32| {
                    terms
                        .iter()
                        .map(|t| meets(term, t) * weight)
                        .max()
                        .unwrap_or(0)
                };
                best(&self.named, NAMED).max(best(&self.described, DESCRIBED))
            })
            .sum()
    }
}

impl Core {
    /// `commands` ranked for `line`: the index and score of each that the line bears on, the best
    /// first, a tie in the order given. What worked for a like line before adds to its score.
    /// `apart` is what the line says besides the word for the computer (`computer::apart`).
    pub(crate) fn ranked(
        &self,
        commands: &[CommandInfo],
        line: &str,
        apart: Option<&[String]>,
    ) -> Vec<(usize, u32)> {
        let asked = terms(line);
        if asked.is_empty() {
            return Vec::new();
        }
        let words = self.registry().words();
        let worked = self.worked_for(line, &asked);
        let mut ranked: Vec<(usize, u32)> = commands
            .iter()
            .enumerate()
            .map(|(n, info)| {
                let said = Said::of(info, words.of(&info.id));
                let score = match apart {
                    Some(rest) if info.provider == COMPUTER => computer::SAID + said.score(rest),
                    _ => said.score(&asked),
                };
                let learned = worked.get(info.id.as_str()).copied().unwrap_or(0);
                (n, score + learned)
            })
            .filter(|(_, score)| *score > 0)
            .collect();
        ranked.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        ranked
    }

    /// The commands that worked in Eris's turns on lines like `line`, with what each earns.
    pub(crate) fn worked_for(&self, line: &str, asked: &[String]) -> HashMap<String, u32> {
        let mut worked = HashMap::new();
        let Some(memory) = self.memory() else {
            return worked;
        };
        let hits = memory.search(line, Some(MemoryKind::Episode), LIKE_TURNS);
        for hit in hits.unwrap_or_default() {
            let MemoryEntry::MemoryEpisode(episode) = hit.entry else {
                continue;
            };
            let theirs = terms(&episode.asked);
            let shared = asked.iter().filter(|t| theirs.contains(t)).count();
            if shared * 100 < asked.len() * LIKE {
                continue;
            }
            for step in episode.steps.into_iter().flatten().filter(|s| s.ok) {
                worked.insert(step.command, WORKED);
            }
        }
        worked
    }
}

/// `description` naming the app `app` it acts on, when it does not already (ADR 0495): a turn
/// may name a command whose app is not in front.
pub(crate) fn naming(description: String, app: Option<&str>) -> String {
    match app {
        Some(app) if !description.to_lowercase().contains(&app.to_lowercase()) => {
            format!("{app}: {description}")
        }
        _ => description,
    }
}

/// An agent command as a tool of its own, when its name and its args schema fit a brain turn;
/// its description names `app`.
pub(crate) fn direct(info: &CommandInfo, app: Option<&str>) -> Option<ToolDefinition> {
    let name = tool_name(&info.id)?;
    let mut schema = info.args_schema.clone().unwrap_or_else(|| {
        let none = json!({ "type": "object", "properties": {}, "additionalProperties": false });
        none.as_object().cloned().unwrap_or_default()
    });
    match schema.get("type") {
        None => {
            schema.insert("type".to_owned(), json!("object"));
        }
        Some(kind) if kind != "object" => return None,
        Some(_) => {}
    }
    let described = info.description.clone();
    let mut description = naming(described.unwrap_or_else(|| info.title.clone()), app);
    if info.read_only == Some(true) {
        description.push_str(" It only reads.");
    }
    if info.irreversible == Some(true) {
        // Whether this call waits depends on the person's level and answers (ADR 0464).
        description.push_str(" A call may wait for the person's approval.");
    }
    Some(ToolDefinition {
        name,
        description,
        schema,
    })
}

#[cfg(test)]
#[path = "tool_rank/tests.rs"]
mod tests;

#[test]
fn spoken_actions_have_local_terms_without_changing_unrelated_commands() {
    for (command, request) in [
        ("endue.system.volume", "음량을 더 높여"),
        ("endue.computer.place", "Arrange these windows in halves"),
        ("endue.computer.steps", "로그인 버튼 눌러 줘"),
        ("desk.calendar.save", "Postpone my appointment"),
        ("endue.terminal.run", "패키지 의존성을 확인해"),
    ] {
        let names = terms(spoken_names(command));
        assert!(terms(request).iter().any(|word| names.contains(word)));
    }
    assert!(spoken_names("other.system.volume").is_empty());
}
