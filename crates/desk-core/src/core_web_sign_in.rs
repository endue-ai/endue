//! The desk's Browser signed in as the desk's account (ADR 0777). When the desk is signed in to
//! endue and the Browser (`endue.browser`) goes to a page of the endue web from somewhere else, the
//! core asks endue AI for a one-time sign-in to the desk's session, puts its code in the views'
//! cookie jar as the cookie endue AI names (on the platform's host), and loads the endue web's
//! sign-in page, which takes the code and opens the page. Nothing crosses the bridge: the Browser
//! asks for the page and sees it come. A view already on the endue web goes on as it is; a sign-in
//! that cannot be had or planted, or that leads anywhere but the web's own sign-in page, leaves the
//! page as it was asked for.

use std::sync::Arc;

use desk_platform::WebLink;

use super::{WebCookie, WebViews};
use crate::account::State;
use crate::account_connectors::web_origin;
use crate::handler::Core;

/// The only caller whose pages are signed in: the desk's own Browser.
const BROWSER: &str = "endue.browser";
/// The endue web's page that takes a sign-in's code, then opens the page it names.
const HANDOFF: &str = "/auth/handoff";
/// The endue web's own sign-in pages: never signed in to, or a sign-in would lead to a sign-in.
const AUTH: &str = "/auth/";
/// Where on the platform a sign-in's cookie may go: its own auth endpoints.
const COOKIE_PATHS: &str = "/api/v1/auth/";

/// What follows `origin` in `url` when `url` is a page of it: its path (at least `/`), query and
/// fragment.
fn page_of(url: &str, origin: &str) -> Option<String> {
    let head = url.get(..origin.len())?;
    if !head.eq_ignore_ascii_case(origin) {
        return None;
    }
    let rest = &url[origin.len()..];
    match rest.chars().next() {
        None => Some("/".to_owned()),
        Some('/') => Some(rest.to_owned()),
        Some('?' | '#') => Some(format!("/{rest}")),
        Some(_) => None,
    }
}

/// Whether `url` is the endue web's sign-in page.
fn is_handoff(url: &str, origin: &str) -> bool {
    page_of(url, origin).is_some_and(|page| {
        let path = page.split(['?', '#']).next().unwrap_or_default();
        path == HANDOFF
    })
}

/// Whether `text` may stand in a cookie as it is: a token of RFC 6265's characters.
fn cookie_safe(text: &str) -> bool {
    !text.is_empty()
        && (text.bytes()).all(|b| b.is_ascii_alphanumeric() || b"-_.~!#$%&'*+^`|".contains(&b))
}

/// The cookie that carries `link`'s code, on the platform at `platform`; `None` for a cookie the
/// desk would not set: a name or a code that is not a plain token, a path off the platform's auth
/// endpoints.
fn cookie_of(link: &WebLink, platform: &str) -> Option<WebCookie> {
    let path = &link.cookie.path;
    let path_safe = path.starts_with(COOKIE_PATHS)
        && (path.bytes()).all(|b| b.is_ascii_alphanumeric() || b"/-_.".contains(&b));
    if !cookie_safe(&link.cookie.name) || !cookie_safe(&link.code) || !path_safe {
        return None;
    }
    Some(WebCookie {
        url: format!("{platform}{path}"),
        name: link.cookie.name.clone(),
        value: link.code.clone(),
        path: path.clone(),
        expires_in: link.expires_in.clamp(1, 300),
    })
}

impl Core {
    /// Where `caller`'s view goes for `url` while it shows `at` (empty: nothing yet), its cookies
    /// in `views`: the endue web's sign-in page, once the sign-in's code is in the cookie jar, when
    /// the caller is the Browser, the desk is signed in, `url` is a page of the endue web other
    /// than its sign-in pages and `at` is not on that web; else `url` itself.
    pub(super) fn signed_in(
        &self,
        caller: &str,
        views: &Arc<dyn WebViews>,
        url: &str,
        at: &str,
    ) -> String {
        let link = || -> Option<String> {
            if caller != BROWSER {
                return None;
            }
            let account = self.account.as_ref()?;
            if account.status().state != State::SignedIn {
                return None;
            }
            let platform = self.studio.platform(Some(account))?;
            let origin = web_origin(platform.base_url());
            let next = page_of(url, &origin)?;
            if next.starts_with(AUTH) || page_of(at, &origin).is_some() {
                return None;
            }
            let refresh = account.refresh_cookie()?;
            let link = platform.web_link(&next, &refresh).ok()?;
            // Only the endue web's own sign-in page: never somewhere else the answer names.
            if !is_handoff(&link.url, &origin) {
                return None;
            }
            let cookie = cookie_of(&link, platform.base_url())?;
            views.set_cookie(&cookie).ok()?;
            Some(link.url)
        };
        link().unwrap_or_else(|| url.to_owned())
    }
}

#[cfg(test)]
mod tests {
    use desk_platform::HandoffCookie;

    use super::*;

    const WEB: &str = "https://endue.ai";
    const PLATFORM: &str = "https://platform.endue.ai";
    const PATH: &str = "/api/v1/auth/web-handoff";

    #[test]
    fn a_page_of_the_web_is_its_path_query_and_fragment() {
        let page = |url| page_of(url, WEB);
        assert_eq!(page("https://endue.ai").as_deref(), Some("/"));
        assert_eq!(page("https://endue.ai/").as_deref(), Some("/"));
        let whole = page("https://ENDUE.ai/a/b?c=1#d");
        assert_eq!(whole.as_deref(), Some("/a/b?c=1#d"));
        assert_eq!(page("https://endue.ai?x").as_deref(), Some("/?x"));
        for other in [
            "https://endue.ai.evil.com/",
            "https://endue.ai:444/",
            "https://endue.ai@evil.com/",
            "http://endue.ai/",
            "https://other.endue.ai/",
            "",
        ] {
            assert_eq!(page(other), None, "{other}");
        }
    }

    #[test]
    fn only_the_webs_own_sign_in_page_takes_a_code() {
        assert!(is_handoff("https://endue.ai/auth/handoff#next=%2F", WEB));
        assert!(is_handoff("https://endue.ai/auth/handoff", WEB));
        assert!(!is_handoff("https://endue.ai/auth/handoffs#next=%2F", WEB));
        assert!(!is_handoff("https://evil.com/auth/handoff#next=%2F", WEB));
    }

    fn link(name: &str, code: &str, path: &str, expires_in: u64) -> WebLink {
        let cookie = HandoffCookie {
            name: name.to_owned(),
            path: path.to_owned(),
        };
        WebLink {
            url: "https://endue.ai/auth/handoff#next=%2F".to_owned(),
            code: code.to_owned(),
            cookie,
            expires_in,
        }
    }

    #[test]
    fn the_code_goes_on_the_platforms_auth_endpoint_alone() {
        let planted = cookie_of(&link("endue_handoff", "Ab-9_x", PATH, 60), PLATFORM).unwrap();
        assert_eq!(planted.url, format!("{PLATFORM}{PATH}"));
        assert_eq!(planted.name, "endue_handoff");
        assert_eq!(planted.value, "Ab-9_x");
        assert_eq!((planted.path.as_str(), planted.expires_in), (PATH, 60));
        assert!(!format!("{planted:?}").contains("Ab-9_x"));
        // At least a second, at most five minutes.
        let lasts = |expires_in| cookie_of(&link("n", "c", PATH, expires_in), PLATFORM);
        assert_eq!(lasts(0).unwrap().expires_in, 1);
        assert_eq!(lasts(86_400).unwrap().expires_in, 300);
        for (name, code, path) in [
            ("endue_handoff", "a;b", PATH),
            ("endue_handoff", "a b", PATH),
            ("endue_handoff", "", PATH),
            ("a=b", "c", PATH),
            ("endue_handoff", "c", "/"),
            ("endue_handoff", "c", "/api/v1/users/me"),
            (
                "endue_handoff",
                "c",
                "/api/v1/auth/web-handoff;domain=endue.ai",
            ),
        ] {
            let refused = cookie_of(&link(name, code, path, 60), PLATFORM);
            assert!(refused.is_none(), "{name} {code} {path}");
        }
    }
}
