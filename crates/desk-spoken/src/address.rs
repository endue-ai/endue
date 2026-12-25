//! An address a line names: "korail.com", "https://github.com/endue-ai/endue", "localhost:3000"
//! (ADR 0987). Some endings are a file's as well ("main.rs", "logo.ai"), so what the line says of it
//! tells whether a page is meant.

use crate::sites::at;

/// How plainly a line says that what it names is a page.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Meant {
    /// It is only opened: "naver.com 열어".
    Opened,
    /// It is gone to: "suno.ai 들어가".
    GoneTo,
    /// A page is what the line asks for: "main.rs 사이트", "크롬에서 main.rs".
    Page,
}

/// Endings that only hosts have.
const HOSTS: &[&str] = &[
    "com", "net", "org", "edu", "gov", "io", "dev", "kr", "jp", "cn", "tw", "hk", "sg", "au", "nz",
    "uk", "us", "ca", "eu", "fr", "de", "ch", "at", "be", "nl", "it", "es", "pt", "se", "dk", "fi",
    "me", "tv", "gg", "co", "wiki", "blog", "shop", "store", "site", "online", "tech", "cloud",
    "xyz", "biz",
];

/// Endings a picture, an app or a source has too, none of which a person goes to.
const NAMES: &[&str] = &["ai", "app", "so", "cc", "page"];

/// The address `said` is, however it was typed, if it is one.
pub(crate) fn address(said: &str, meant: Meant) -> Option<String> {
    if said.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    let letters = |scheme: &str| scheme.chars().all(|c| c.is_ascii_alphabetic());
    let (scheme, rest) = match said.split_once("://") {
        Some((scheme, rest)) if letters(scheme) => (Some(scheme.to_ascii_lowercase()), rest),
        _ => (None, said),
    };
    let split = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let (place, path) = rest.split_at(split);
    let place = place.to_ascii_lowercase();
    let (host, port) = match place.split_once(':') {
        Some((host, port)) => (host, Some(port)),
        None => (place.as_str(), None),
    };
    if port.is_some_and(|port| port.parse::<u16>().is_err()) {
        return None;
    }
    let here = host == "localhost" || numbered(host);
    let scheme = match scheme.as_deref() {
        Some(scheme @ ("http" | "https")) if here || is_host(host) => scheme,
        Some(_) => return None,
        None if here => "http",
        None if is_host(host) && ends_as_one(host, meant) => "https",
        None => return None,
    };
    let path = escaped(path, |c| c.is_ascii_graphic());
    Some(format!("{scheme}://{place}{path}"))
}

/// Four numbers: "192.168.0.1".
fn numbered(host: &str) -> bool {
    let parts: Vec<&str> = host.split('.').collect();
    parts.len() == 4 && parts.iter().all(|part| part.parse::<u8>().is_ok())
}

/// Whether `host` is written as a host is: labels of letters, digits and hyphens with dots between
/// them, the last of letters alone.
fn is_host(host: &str) -> bool {
    let label = |label: &str| {
        let kept = |c: char| c.is_ascii_alphanumeric() || c == '-';
        !label.is_empty()
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label.chars().all(kept)
    };
    let last = host.rsplit_once('.').map(|(_, last)| last);
    let word = |last: &str| last.len() > 1 && last.chars().all(|c| c.is_ascii_alphabetic());
    host.split('.').all(label) && last.is_some_and(word)
}

/// Whether the ending of `host` tells it from a file, `meant` as it is.
fn ends_as_one(host: &str, meant: Meant) -> bool {
    let ending = host.rsplit('.').next().unwrap_or_default();
    match meant {
        Meant::Page => true,
        _ if host.starts_with("www.") && host.matches('.').count() > 1 => true,
        _ if HOSTS.contains(&ending) || at(host).is_some() => true,
        Meant::GoneTo => NAMES.contains(&ending),
        Meant::Opened => false,
    }
}

/// `text` as an address carries it: each byte of a character that `stays` does not keep as `%XX`.
pub(crate) fn escaped(text: &str, stays: impl Fn(char) -> bool) -> String {
    let mut out = String::with_capacity(text.len());
    let mut bytes = [0; 4];
    for c in text.chars() {
        if stays(c) {
            out.push(c);
            continue;
        }
        for byte in c.encode_utf8(&mut bytes).bytes() {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use Meant::{GoneTo, Opened, Page};

    #[test]
    fn an_address_is_read_however_it_is_typed() {
        for (said, url) in [
            ("korail.com", "https://korail.com"),
            ("Naver.com", "https://naver.com"),
            ("www.gov.kr", "https://www.gov.kr"),
            ("www.example.museum", "https://www.example.museum"),
            ("news.bbc.co.uk/a?b=1#c", "https://news.bbc.co.uk/a?b=1#c"),
            (
                "github.com/endue-ai/endue",
                "https://github.com/endue-ai/endue",
            ),
            ("http://example.com", "http://example.com"),
            ("HTTPS://Example.com/Case", "https://example.com/Case"),
            ("https://my-site.zip/a", "https://my-site.zip/a"),
            (
                "ko.wikipedia.org/wiki/서울",
                "https://ko.wikipedia.org/wiki/%EC%84%9C%EC%9A%B8",
            ),
            ("localhost", "http://localhost"),
            ("localhost:3000/login", "http://localhost:3000/login"),
            ("127.0.0.1:8080", "http://127.0.0.1:8080"),
            ("192.168.0.1", "http://192.168.0.1"),
            ("claude.ai", "https://claude.ai"),
            ("endue.ai/design", "https://endue.ai/design"),
            ("a.com/?u=https://b.kr", "https://a.com/?u=https://b.kr"),
        ] {
            assert_eq!(address(said, Opened).as_deref(), Some(url), "{said}");
        }
    }

    #[test]
    fn a_file_a_number_and_a_word_are_no_address() {
        for said in [
            "",
            ".",
            "naver",
            "main.rs",
            "logo.ai",
            "Safari.app",
            "readme.md",
            "index.html",
            "3.5",
            "v1.2.3",
            "1.2.3.400",
            "a..com",
            "-a.com",
            ".com",
            "naver.com.",
            "네이버.com",
            "team@endue.ai",
            "https://someone@example.com",
            "file:///etc/hosts",
            "javascript://a.com",
            "https://",
            "localhost:99999",
            "naver.com:port",
            "naver.com korail.com",
        ] {
            assert_eq!(address(said, Opened), None, "{said}");
        }
    }

    #[test]
    fn what_the_line_says_tells_a_page_from_a_file() {
        let read = |said, meant| address(said, meant).is_some();
        for (said, reads) in [
            ("suno.ai", [false, true, true]),
            ("v0.app", [false, true, true]),
            // An editor goes to a file.
            ("main.rs", [false, false, true]),
            ("index.html", [false, false, true]),
            ("naver.com", [true, true, true]),
            ("3.5", [false, false, false]),
        ] {
            assert_eq!(
                [Opened, GoneTo, Page].map(|m| read(said, m)),
                reads,
                "{said}"
            );
        }
    }
}
