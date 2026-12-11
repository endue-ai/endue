//! Whether the person's own line asked for an act on the computer (ADR 0470): an agent's lock,
//! sleep or display sleep runs with no card when the line of its turn names it, and waits for the
//! person otherwise. The words are a short fixed list in English and Korean; a command's id or a
//! tool's name inside the line (`endue.system.lock`, `endue_system_lock`) names nothing, so an
//! agent cannot ask for itself. Other languages wait for the person until ED-15.

use desk_bridge::SystemAct;

/// English words, matched whole.
const LOCK_EN: &[&str] = &["lock"];
const SLEEP_EN: &[&str] = &["sleep", "asleep"];
const DISPLAY_EN: &[&str] = &[
    "display", "displays", "screen", "screens", "monitor", "monitors",
];
const OFF_EN: &[&str] = &["off", "sleep", "dark", "blank"];

/// Korean stems, matched inside a word (a stem takes endings: 잠가 줘, 잠그고, 잠궈).
const LOCK_KO: &[&str] = &["잠가", "잠그", "잠궈", "잠금", "잠갔"];
const SLEEP_KO: &[&str] = &["잠자기", "재워", "재우", "절전", "잠들"];
const DISPLAY_KO: &[&str] = &["화면", "모니터", "디스플레이"];
const OFF_KO: &[&str] = &["꺼", "끄", "끈", "절전", "재워", "재우"];

/// The line's words, lower-cased, without the punctuation around them; a word that still holds
/// `.`, `_`, `:`, `/` or a quote is an identifier, not a word.
fn words(line: &str) -> Vec<String> {
    line.split_whitespace()
        .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()))
        .filter(|w| !w.is_empty())
        .filter(|w| !w.contains(['.', '_', ':', '/', '"', '\'', '{', '}', '=']))
        .map(str::to_lowercase)
        .collect()
}

fn has(words: &[String], english: &[&str], korean: &[&str]) -> bool {
    words
        .iter()
        .any(|w| english.contains(&w.as_str()) || korean.iter().any(|stem| w.contains(stem)))
}

/// Whether `line` asks for `act`. Only lock, sleep and display sleep are asked for this way;
/// every other act answers false.
pub(crate) fn asks_for(line: &str, act: SystemAct) -> bool {
    let words = words(line);
    let display = has(&words, DISPLAY_EN, DISPLAY_KO);
    match act {
        SystemAct::Lock => has(&words, LOCK_EN, LOCK_KO),
        SystemAct::SleepDisplay => display && has(&words, OFF_EN, OFF_KO),
        // "Sleep the display" asks for the display, not the computer.
        SystemAct::Sleep => !display && has(&words, SLEEP_EN, SLEEP_KO),
        _ => false,
    }
}

/// A radio an agent turns on or off (ADR 0471).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Radio {
    Wifi,
    Bluetooth,
}

impl Radio {
    /// Its command's name in `endue.system`.
    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::Wifi => "wifi",
            Self::Bluetooth => "bluetooth",
        }
    }
}

const WIFI_EN: &[&str] = &["wifi", "wi-fi", "wlan", "wireless"];
const WIFI_KO: &[&str] = &["와이파이", "무선랜"];
const BLUETOOTH_EN: &[&str] = &["bluetooth"];
const BLUETOOTH_KO: &[&str] = &["블루투스"];

/// Whether `line` names `radio`: then turning it on or off needs no card.
pub(crate) fn names_radio(line: &str, radio: Radio) -> bool {
    let words = words(line);
    match radio {
        Radio::Wifi => has(&words, WIFI_EN, WIFI_KO),
        Radio::Bluetooth => has(&words, BLUETOOTH_EN, BLUETOOTH_KO),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_names_a_radio_in_english_or_korean() {
        assert!(names_radio("와이파이 꺼 줘", Radio::Wifi));
        assert!(names_radio("Turn Wi-Fi off, please", Radio::Wifi));
        assert!(names_radio("turn bluetooth on", Radio::Bluetooth));
        assert!(names_radio("블루투스 켜줘", Radio::Bluetooth));
        assert!(!names_radio("turn bluetooth on", Radio::Wifi));
        assert!(!names_radio("run endue.system.wifi", Radio::Wifi));
        assert!(!names_radio("화면 밝기 올려 줘", Radio::Bluetooth));
    }

    #[test]
    fn a_line_names_the_lock_in_english_or_korean() {
        for line in [
            "Lock the screen",
            "lock it, please",
            "화면 잠가 줘",
            "맥 잠그고 나갈게",
        ] {
            assert!(asks_for(line, SystemAct::Lock), "{line}");
        }
        for line in ["unlock", "what time is it", "화면 꺼 줘"] {
            assert!(!asks_for(line, SystemAct::Lock), "{line}");
        }
    }

    #[test]
    fn a_command_id_or_tool_name_in_the_line_names_nothing() {
        for line in [
            "tool endue_system_lock as eris: {}",
            r#"tool desk-run as eris: {"command": "endue.system.lock"}"#,
            "run endue.system.sleep now",
        ] {
            for act in [SystemAct::Lock, SystemAct::Sleep, SystemAct::SleepDisplay] {
                assert!(!asks_for(line, act), "{line} {act:?}");
            }
        }
    }

    #[test]
    fn the_display_and_the_computer_sleep_apart() {
        assert!(asks_for("turn off the screen", SystemAct::SleepDisplay));
        assert!(asks_for("화면 꺼 줘", SystemAct::SleepDisplay));
        assert!(asks_for("sleep the display", SystemAct::SleepDisplay));
        assert!(!asks_for("sleep the display", SystemAct::Sleep));
        assert!(asks_for("put the computer to sleep", SystemAct::Sleep));
        assert!(asks_for("맥 잠자기 해 줘", SystemAct::Sleep));
        assert!(!asks_for(
            "put the computer to sleep",
            SystemAct::SleepDisplay
        ));
        assert!(!asks_for("restart", SystemAct::Restart));
    }
}
