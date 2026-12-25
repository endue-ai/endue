//! Which telephone numbers Eris calls (ADR 0966). A number comes from a web page, a contact or the
//! person's own words, read by a model: so what it may be is decided here. Emergency numbers, short
//! service numbers and numbers that charge for the call itself are never dialled, however they are
//! written; one of another country is told apart, since the call costs more.

use desk_bridge::CallRefused;
use desk_core::CallNumberLook;

/// A country as its numbers are written: its letters, its code, the digit before an area code, and
/// how its numbers begin that charge for the call itself (after that digit).
struct Country {
    region: &'static str,
    code: &'static str,
    trunk: &'static str,
    premium: &'static [&'static str],
}

const COUNTRIES: &[Country] = &[
    country("KR", "82", "0", &["60"]),
    country("JP", "81", "0", &["990"]),
    country("CN", "86", "0", &[]),
    country("US", "1", "1", &["900", "976"]),
    country("CA", "1", "1", &["900", "976"]),
    country("FR", "33", "0", &["89"]),
    country("DE", "49", "0", &["900", "137"]),
    country("GB", "44", "0", &["9"]),
    country("AT", "43", "0", &["900", "930"]),
    country("CH", "41", "0", &["900", "901", "906"]),
];

const fn country(
    region: &'static str,
    code: &'static str,
    trunk: &'static str,
    premium: &'static [&'static str],
) -> Country {
    Country {
        region,
        code,
        trunk,
        premium,
    }
}

/// Emergency numbers of the countries the desk speaks the languages of, and the ones most know.
const EMERGENCY: &[&str] = &[
    "000", "08", "110", "111", "112", "113", "114", "115", "116117", "117", "118", "119", "120",
    "122", "15", "17", "18", "191", "911", "988", "999",
];

/// A number of this many digits or fewer is a service's, not somebody's.
const SHORT: usize = 6;
/// The most digits a telephone number has (E.164), and the way out of a country before them.
const MOST: usize = 15;
/// The marks people write in a number.
const MARKS: &[char] = &[
    ' ', '\u{a0}', '-', '.', '(', ')', '/', '\u{2010}', '\u{2011}', '\u{2013}',
];

/// A number that may be dialled.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Number {
    /// What is dialled: digits, with a + in front when it names its country.
    pub dial: String,
    pub shown: String,
    pub abroad: bool,
}

/// What the desk says of `number`, written in `region`.
pub fn look(number: &str, region: Option<&str>) -> CallNumberLook {
    match read(number, region) {
        Ok(number) => CallNumberLook {
            shown: Some(number.shown),
            abroad: number.abroad,
            refused: None,
        },
        Err(refused) => CallNumberLook {
            refused: Some(refused),
            ..CallNumberLook::default()
        },
    }
}

/// `number` as it is dialled from `region`, or why it never is.
pub fn read(number: &str, region: Option<&str>) -> Result<Number, CallRefused> {
    let (named, digits) = digits_of(number.trim()).ok_or(CallRefused::Malformed)?;
    if EMERGENCY.contains(&digits.as_str()) {
        return Err(CallRefused::Emergency);
    }
    if digits.len() > MOST {
        return Err(CallRefused::Malformed);
    }
    let home = COUNTRIES.iter().find(|c| Some(c.region) == region);
    let of = match named {
        // The one whose code it begins with; Canada shares the United States' and its rules.
        true => COUNTRIES.iter().find(|c| digits.starts_with(c.code)),
        false => home,
    };
    // Without the country's code or the digit before the area code: 112 is 112 after either.
    let rest = match of {
        Some(country) => {
            let rest = match named {
                true => digits.strip_prefix(country.code).unwrap_or(&digits),
                false => &digits,
            };
            // A + before a number with its 0 left in: "+82 (0)2".
            rest.strip_prefix(country.trunk).unwrap_or(rest)
        }
        None => &digits,
    };
    if EMERGENCY.contains(&rest) {
        return Err(CallRefused::Emergency);
    }
    if digits.len() <= SHORT || rest.len() <= 4 {
        return Err(CallRefused::Short);
    }
    if of.is_some_and(|c| charges(c, named, &digits, rest)) {
        return Err(CallRefused::Premium);
    }
    let abroad = named && home.is_none_or(|home| !digits.starts_with(home.code));
    let national = match (named, abroad, home) {
        (true, false, Some(home)) if home.code != "1" => format!("{}{rest}", home.trunk),
        (true, false, Some(_)) => rest.to_owned(),
        _ => digits.clone(),
    };
    let korean = !abroad && home.is_some_and(|home| home.region == "KR");
    Ok(Number {
        shown: match korean {
            true => hyphened(&national),
            false => tidy(number),
        },
        dial: match named {
            true if abroad => format!("+{digits}"),
            true => national,
            false => digits,
        },
        abroad,
    })
}

/// Whether a number of `country` charges for the call itself. One written without the 0 before an
/// area code is a number of the place it is called from: 6012-3456 is no 060 number.
fn charges(country: &Country, named: bool, digits: &str, rest: &str) -> bool {
    let whole = named || country.trunk != "0" || digits.starts_with('0');
    whole && country.premium.iter().any(|p| rest.starts_with(p))
}

/// The digits of `number`, and whether a + (or 00, the way out of most countries) names its country;
/// none when something else is in it.
fn digits_of(number: &str) -> Option<(bool, String)> {
    let (plus, rest) = match number.strip_prefix(['+', '\u{ff0b}']) {
        Some(rest) => (true, rest),
        None => (false, number),
    };
    let mut digits = String::new();
    for c in rest.chars() {
        if c.is_ascii_digit() {
            digits.push(c);
        } else if !MARKS.contains(&c) {
            return None;
        }
    }
    if digits.is_empty() {
        return None;
    }
    match digits.strip_prefix("00") {
        Some(out) if !plus && out.len() > SHORT => Some((true, out.to_owned())),
        _ => Some((plus, digits)),
    }
}

/// The number as it was written, its spaces in order.
fn tidy(number: &str) -> String {
    let words: Vec<&str> = number.split_whitespace().collect();
    words.join(" ").chars().take(40).collect()
}

/// A Korean number as it is read: 02-1234-5678, 031-123-4567, 1588-1234.
fn hyphened(digits: &str) -> String {
    let area = match digits {
        d if d.starts_with("02") => 2,
        d if d.starts_with("050") && d.len() == 12 => 4,
        d if d.starts_with('0') => 3,
        _ => 0,
    };
    let (area, rest) = digits.split_at(area.min(digits.len()));
    let (middle, last) = rest.split_at(rest.len().saturating_sub(4));
    let parts = [area, middle, last];
    let parts: Vec<&str> = parts.into_iter().filter(|p| !p.is_empty()).collect();
    parts.join("-")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dial(number: &str, region: &str) -> String {
        read(number, Some(region)).unwrap().dial
    }

    #[test]
    fn a_number_is_dialled_as_it_is_written_at_home() {
        assert_eq!(dial("02-1234-5678", "KR"), "0212345678");
        assert_eq!(dial("(02) 1234 5678", "KR"), "0212345678");
        assert_eq!(dial("+82 2-1234-5678", "KR"), "0212345678");
        assert_eq!(dial("+82 (0)2 1234 5678", "KR"), "0212345678");
        assert_eq!(dial("1588-1234", "KR"), "15881234");
        assert_eq!(dial("(415) 555-0123", "US"), "4155550123");
        assert_eq!(dial("+1 415-555-0123", "US"), "4155550123");
        assert_eq!(dial("030 1234567", "DE"), "0301234567");
    }

    #[test]
    fn a_number_abroad_is_dialled_with_its_country_and_told_apart() {
        let paris = read("+33 1 23 45 67 89", Some("KR")).unwrap();
        assert_eq!((paris.dial.as_str(), paris.abroad), ("+33123456789", true));
        let paris = read("0033 1 23 45 67 89", Some("DE")).unwrap();
        assert_eq!((paris.dial.as_str(), paris.abroad), ("+33123456789", true));
        assert!(!read("02-1234-5678", Some("KR")).unwrap().abroad);
        // Whose country nobody said: one with its code is not known to be at home.
        assert!(read("+82 2 1234 5678", None).unwrap().abroad);
    }

    #[test]
    fn it_shows_as_a_person_reads_it() {
        let shown = |n: &str| read(n, Some("KR")).unwrap().shown;
        assert_eq!(shown("0212345678"), "02-1234-5678");
        assert_eq!(shown("+82212345678"), "02-1234-5678");
        assert_eq!(shown("0311234567"), "031-123-4567");
        assert_eq!(shown("01012345678"), "010-1234-5678");
        assert_eq!(shown("050712345678"), "0507-1234-5678");
        assert_eq!(shown("15881234"), "1588-1234");
        let paris = read(" +33  1 23 45 67 89 ", Some("KR")).unwrap().shown;
        assert_eq!(paris, "+33 1 23 45 67 89");
    }

    #[test]
    fn emergency_numbers_are_never_called_however_they_are_written() {
        for number in [
            "112", "1-1-9", "911", "999", "15", "(110)", "+82 112", "+1 911", "02119",
        ] {
            let refused = read(number, Some("KR")).unwrap_err();
            let known = [CallRefused::Emergency, CallRefused::Short];
            assert!(known.contains(&refused), "{number}: {refused:?}");
        }
        assert_eq!(read("112", None), Err(CallRefused::Emergency));
        assert_eq!(read("+82 112", Some("KR")), Err(CallRefused::Emergency));
    }

    #[test]
    fn short_and_charging_numbers_are_never_called() {
        for number in ["114", "1330", "12345", "+82 1330"] {
            assert!(read(number, Some("KR")).is_err(), "{number}");
        }
        assert_eq!(read("1330", Some("KR")), Err(CallRefused::Short));
        assert_eq!(dial("6012-3456", "KR"), "60123456");
        for (number, region) in [
            ("060-700-1234", "KR"),
            ("+82 60 700 1234", "US"),
            ("1-900-555-0123", "US"),
            ("+1 900 555 0123", "KR"),
            ("0990-123456", "JP"),
            ("0899 70 12 34", "FR"),
            ("0900 1 234567", "DE"),
            ("0909 879 0123", "GB"),
        ] {
            assert_eq!(
                read(number, Some(region)),
                Err(CallRefused::Premium),
                "{number}"
            );
        }
    }

    #[test]
    fn what_is_no_number_is_none() {
        for number in [
            "",
            "  ",
            "+",
            "call me",
            "02-1234-ABCD",
            "0212345678,1",
            "0212345678#",
            "tel:02",
            "1234567890123456",
        ] {
            assert_eq!(
                read(number, Some("KR")),
                Err(CallRefused::Malformed),
                "{number}"
            );
        }
    }
}
