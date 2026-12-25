//! Opening a web page in a browser (ADR 0986): the browser is handed the address as from a link
//! pressed in another app, so the page comes in a tab of its own, with no key pressed and nothing on
//! the screen read. Only what is plainly a page's address goes: http or https, a host, and no name or
//! password before it, which hides where an address leads. The check runs before anyone is asked and
//! again just before the system is.

use std::fmt;

use crate::open::Opener;
use crate::{Error, invalid};

/// The longest address, in bytes.
const MOST: usize = 8192;

/// A page's address and the browser it opens in, checked.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Visit {
    pub url: String,
    pub browser: Opener,
}

impl fmt::Display for Visit {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "open {} in {}", self.url, self.browser)
    }
}

/// What follows `scheme://` in `url`, in any case.
fn after<'a>(url: &'a str, scheme: &str) -> Option<&'a str> {
    let (own, rest) = url.split_once("://")?;
    own.eq_ignore_ascii_case(scheme).then_some(rest)
}

/// `Ok` when `url` is the address of a web page, else `invalid_params` saying what it is not.
pub fn check_page(url: &str) -> Result<(), Error> {
    let refuse = |why: &str| Err(invalid(format!("this is no web page's address: {why}")));
    if url.len() > MOST {
        return refuse("it is too long");
    }
    let Some(rest) = after(url, "https").or_else(|| after(url, "http")) else {
        return refuse("it does not begin with http:// or https://");
    };
    // A browser reads a backslash as a slash, so what stands before one is not what it seems.
    if url.contains(|c: char| c.is_whitespace() || c.is_control() || c == '\\') {
        return refuse("it has a space or a backslash in it");
    }
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if host.contains('@') {
        return refuse("it has a name or a password in it");
    }
    // What stands before the port, or a number in brackets.
    let name = host.split(':').next().unwrap_or_default();
    if name.trim_matches('.').is_empty() {
        return refuse("it names no site");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ErrorCode;

    #[test]
    fn a_pages_address_is_one_of_the_webs() {
        for url in [
            "https://www.korail.com",
            "http://localhost:4173/board?tab=2#top",
            "HTTPS://Example.com/",
            "https://search.example.com/search?query=%EB%82%A0%EC%94%A8&page=2",
            "https://한글.한국/길",
            "https://example.com/@person",
            "https://example.com?to=a@example.com",
            "http://[::1]:8080/",
        ] {
            assert_eq!(check_page(url), Ok(()), "{url}");
        }
    }

    #[test]
    fn anything_else_is_refused_and_told_why() {
        for (url, why) in [
            ("", "begin"),
            ("korail.com", "begin"),
            ("file:///etc/passwd", "begin"),
            ("javascript:alert(1)", "begin"),
            ("javascript://example.com/%0aalert(1)", "begin"),
            ("mailto:a@example.com", "begin"),
            ("https:/example.com", "begin"),
            ("https://", "no site"),
            ("https:///path", "no site"),
            ("https://?q=1", "no site"),
            ("https://:443/", "no site"),
            ("https://./", "no site"),
            ("https://bank.example@evil.example/", "password"),
            ("https://bank.example:443@evil.example", "password"),
            ("https://evil.example\\@bank.example/", "backslash"),
            ("https://example.com/a b", "space"),
            ("https://example.com/\n", "space"),
        ] {
            let error = check_page(url).unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidParams, "{url}");
            assert!(error.message.contains(why), "{url}: {}", error.message);
        }
        let long = format!("https://example.com/{}", "가".repeat(MOST / 3));
        assert!(check_page(&long).unwrap_err().message.contains("too long"));
    }
}
