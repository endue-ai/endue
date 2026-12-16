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

/// `cookie` as CEF takes it, expiring `expires_in` seconds after `now`.
fn cef_cookie(cookie: &WebCookie, now: Basetime) -> Cookie {
    let lasts = i64::try_from(cookie.expires_in).unwrap_or(i64::MAX / MICROS);
    let strict = sys::cef_cookie_same_site_t::CEF_COOKIE_SAME_SITE_STRICT_MODE;
    Cookie {
        name: cookie.name.as_str().into(),
        value: cookie.value.as_str().into(),
        // No domain: the cookie is the URL's host's alone.
        domain: CefString::default(),
        path: cookie.path.as_str().into(),
        secure: i32::from(cookie.url.starts_with("https://")),
        httponly: 1,
        has_expires: 1,
        expires: Basetime {
            val: now.val.saturating_add(lasts.saturating_mul(MICROS)),
        },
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

    #[test]
    fn a_sign_ins_cookie_is_its_hosts_alone_strict_and_short_lived() {
        let cookie = WebCookie {
            url: "https://platform.endue.ai/api/v1/auth/web-handoff".to_owned(),
            name: "endue_handoff".to_owned(),
            value: "c0de".to_owned(),
            path: "/api/v1/auth/web-handoff".to_owned(),
            expires_in: 60,
        };
        let set = cef_cookie(&cookie, Basetime { val: 1_000 });
        assert_eq!(set.name.to_string(), "endue_handoff");
        assert_eq!(set.value.to_string(), "c0de");
        assert_eq!(set.domain.to_string(), "");
        assert_eq!(set.path.to_string(), "/api/v1/auth/web-handoff");
        assert_eq!((set.secure, set.httponly, set.has_expires), (1, 1, 1));
        assert_eq!(set.expires.val, 1_000 + 60 * MICROS);
        let strict = sys::cef_cookie_same_site_t::CEF_COOKIE_SAME_SITE_STRICT_MODE;
        assert_eq!(*set.same_site.as_ref(), strict);
        // A platform on this machine answers over http: no Secure, or the cookie never goes back.
        let local = WebCookie {
            url: "http://127.0.0.1:4000/api/v1/auth/web-handoff".to_owned(),
            ..cookie
        };
        assert_eq!(cef_cookie(&local, Basetime { val: 0 }).secure, 0);
    }
}
