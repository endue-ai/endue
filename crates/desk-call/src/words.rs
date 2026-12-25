//! What a call says on the screen, in the languages the desk speaks: the words of its two buttons,
//! its running clock and the number that is called.

/// The button that places the call.
const CALL: [&str; 14] = [
    "call",
    "통화",
    "전화",
    "전화 걸기",
    "전화하기",
    "発信",
    "通話",
    "電話をかける",
    "呼叫",
    "拨打",
    "拨号",
    "通话",
    "appeler",
    "anrufen",
];

/// The button that ends it.
const END: [&str; 21] = [
    "end",
    "end call",
    "hang up",
    "종료",
    "통화 종료",
    "전화 끊기",
    "끊기",
    "終了",
    "通話終了",
    "通話を終了",
    "結束",
    "结束",
    "结束通话",
    "挂断",
    "terminer",
    "raccrocher",
    "terminer l'appel",
    "mettre fin à l'appel",
    "beenden",
    "auflegen",
    "anruf beenden",
];

/// How many of the number's last digits must stand on the screen: the same in every way to write it.
const TAIL: usize = 7;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Button {
    Call,
    End,
}

/// The button `text` names, whole.
pub(crate) fn button(text: &str) -> Option<Button> {
    let said = text.trim().to_lowercase().replace('’', "'");
    if CALL.contains(&said.as_str()) {
        Some(Button::Call)
    } else if END.contains(&said.as_str()) {
        Some(Button::End)
    } else {
        None
    }
}

/// The seconds a call's clock shows: `0:07`, `12:34`, `1:02:03`, alone or beside a dot.
pub(crate) fn clock(text: &str) -> Option<u64> {
    let said = text.trim_matches(|c: char| !c.is_ascii_digit() && !c.is_alphabetic());
    let parts: Vec<&str> = said.split(':').collect();
    if !(2..=3).contains(&parts.len()) {
        return None;
    }
    let mut seconds = 0;
    for (at, part) in parts.iter().enumerate() {
        let wide = part.len() == 2 || (at == 0 && part.len() == 1);
        if !wide || !part.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let n: u64 = part.parse().ok()?;
        if at > 0 && n > 59 {
            return None;
        }
        seconds = seconds * 60 + n;
    }
    Some(seconds)
}

/// Whether `text` shows the number whose digits are `number`, however it is written.
pub(crate) fn shows(text: &str, number: &str) -> bool {
    let digits = |s: &str| -> String { s.chars().filter(char::is_ascii_digit).collect() };
    let number = digits(number);
    let from = number.len().saturating_sub(TAIL);
    let tail = number.get(from..).unwrap_or_default();
    tail.len() == TAIL && digits(text).ends_with(tail)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_button_is_named_by_its_whole_word_in_every_language() {
        for word in [
            "Call",
            " 통화 ",
            "전화 걸기",
            "発信",
            "呼叫",
            "Appeler",
            "Anrufen",
        ] {
            assert_eq!(button(word), Some(Button::Call), "{word}");
        }
        for word in [
            "End",
            "종료",
            "終了",
            "挂断",
            "Mettre fin à l’appel",
            "Auflegen",
        ] {
            assert_eq!(button(word), Some(Button::End), "{word}");
        }
        for word in [
            "Call Back",
            "부재중 전화",
            "Recent Calls",
            "다시 통화",
            "End & Accept",
            "",
        ] {
            assert_eq!(button(word), None, "{word}");
        }
    }

    #[test]
    fn a_clock_is_read_and_a_time_of_day_with_words_is_not() {
        assert_eq!(clock("0:07"), Some(7));
        assert_eq!(clock("• 00:41"), Some(41));
        assert_eq!(clock("12:34"), Some(754));
        assert_eq!(clock("1:02:03"), Some(3723));
        for text in [
            "오후 3:12",
            "11:42 AM",
            "0:7",
            "0:61",
            "7",
            "1:2:3:4",
            ":",
            "",
            "3:1a",
            "100:00",
        ] {
            assert_eq!(clock(text), None, "{text}");
        }
    }

    #[test]
    fn a_number_is_the_same_however_it_is_written() {
        for text in [
            "02-318-4477",
            "+82 2 318 4477",
            "(02) 318-4477",
            "‎+82 (0)2-318-4477",
        ] {
            assert!(shows(text, "+8223184477"), "{text}");
        }
        for text in ["02-318-4478", "4477", "318 44770", "", "소담"] {
            assert!(!shows(text, "+8223184477"), "{text}");
        }
        // Too short to be told from another.
        assert!(!shows("4477", "4477"));
    }
}
