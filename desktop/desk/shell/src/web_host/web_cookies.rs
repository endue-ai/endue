//! The desk's own cookies in the web views' shared cookie jar (ADR 0777): the code of a one-time
//! sign-in to the endue web, which the core puts there before the Browser opens the web's sign-in
//! page, so the code never travels in an address. Host-only, HttpOnly, SameSite=Strict, Secure on
//! an https address, gone when it expires. No page and no app sets a cookie through here, and the
//! value is never logged.

use std::sync::mpsc::Sender;

use cef::*;
use desk_core::{WebCookie, WebError};

use super::WebHost;

/// Microseconds in a second: CEF's wall clock counts them.
const MICROS: i64 = 1_000_000;

contained! { wrap_set_cookie_callback:
    struct Planted {
        done: Sender<bool>,
    }

    impl SetCookieCallback {
        fn on_complete(&self, success: ::std::os::raw::c_int) {
            let _ = self.done.send(success == 1);
        }
    }
}

/// When a cookie set at `now` (CEF's microseconds) expires, and whether it is Secure: a platform on
/// this machine answers over http, and a Secure cookie would never go back to it. Plain numbers,
/// so a unit test reads them without CEF, whose strings need its framework loaded.
fn lifetime(cookie: &WebCookie, now: i64) -> (i64, bool) {
    let lasts = i64::try_from(cookie.expires_in).unwrap_or(i64::MAX / MICROS);
    let expires = now.saturating_add(lasts.saturating_mul(MICROS));
    (expires, cookie.url.starts_with("https://"))
}

/// `cookie` as CEF takes it, expiring `expires_in` seconds after `now`.
fn cef_cookie(cookie: &WebCookie, now: Basetime) -> Cookie {
    let (expires, secure) = lifetime(cookie, now.val);
    let strict = sys::cef_cookie_same_site_t::CEF_COOKIE_SAME_SITE_STRICT_MODE;
    Cookie {
        name: cookie.name.as_str().into(),
        value: cookie.value.as_str().into(),
        // No domain: the cookie is the URL's host's alone.
        domain: CefString::default(),
        path: cookie.path.as_str().into(),
        secure: i32::from(secure),
        httponly: 1,
        has_expires: 1,
        expires: Basetime { val: expires },
        same_site: CookieSameSite::from(strict),
        ..Default::default()
    }
}

impl WebHost {
    /// Put `cookie` in the cookie jar every web view shares; `planted` hears whether it took.
    pub fn web_set_cookie(
        &self,
        cookie: &WebCookie,
        planted: Sender<bool>,
    ) -> Result<(), WebError> {
        let failed = |why: &str| WebError::Failed(format!("the cookie was not set: {why}"));
        let context = self.web_context().ok_or_else(|| failed("no cookie jar"))?;
        let manager = (context.cookie_manager(None)).ok_or_else(|| failed("no cookie manager"))?;
        let value = cef_cookie(cookie, basetime_now());
        let mut callback = Planted::new(planted);
        let url = CefString::from(cookie.url.as_str());
        if manager.set_cookie(Some(&url), Some(&value), Some(&mut callback)) != 1 {
            return Err(failed("the address or the cookie was refused"));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // CEF's strings call into its framework, which a unit test does not load (building a `Cookie`
    // here ended the test binary with SIGSEGV): the test reads the plain parts.
    #[test]
    fn a_sign_ins_cookie_is_short_lived_and_secure_only_over_https() {
        let cookie = WebCookie {
            url: "https://platform.endue.ai/api/v1/auth/web-handoff".to_owned(),
            name: "endue_handoff".to_owned(),
            value: "c0de".to_owned(),
            path: "/api/v1/auth/web-handoff".to_owned(),
            expires_in: 60,
        };
        assert_eq!(lifetime(&cookie, 1_000), (1_000 + 60 * MICROS, true));
        // A platform on this machine answers over http: no Secure, or the cookie never goes back.
        let local = WebCookie {
            url: "http://127.0.0.1:4000/api/v1/auth/web-handoff".to_owned(),
            ..cookie.clone()
        };
        assert_eq!(lifetime(&local, 0), (60 * MICROS, false));
        // A lifetime past what the clock holds stops near its end instead of wrapping round.
        let forever = WebCookie {
            expires_in: u64::MAX,
            ..cookie
        };
        assert!(lifetime(&forever, 1_000).0 > i64::MAX - MICROS);
    }
}
