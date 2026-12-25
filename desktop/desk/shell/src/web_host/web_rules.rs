//! What a web view's page may reach (#273, ADR 0216), and how its surface is named. A view's
//! surface is `web:<its window's surface host>`: never an app surface's host, so nothing that
//! reads a host as an app's (the relay, the bridge's sender) takes it for one. Its page loads
//! what the web is made of and nothing of the desk's: no desk scheme, no file, no DevTools page.
//! Its own address is http or https, on a host the core allows (`WebHost::web_may_visit`).

use crate::words::{self, Language};

/// A view's surface id: this, then its window's surface host.
pub const SURFACE: &str = "web:";
/// The page a view shows before its first address.
pub const BLANK: &str = "about:blank";
/// The empty page Chromium puts where an address did not load.
const FAILED: &str = "chrome-error://chromewebdata/";

/// The surface of the view in the window whose surface host is `host`.
pub fn surface_of(host: &str) -> String {
    format!("{SURFACE}{host}")
}

/// The surface host of the window a view's surface `surface` lies in, if it is a view's.
pub fn host_of(surface: &str) -> Option<&str> {
    surface
        .strip_prefix(SURFACE)
        .filter(|host| !host.is_empty())
}

/// Whether surface `surface` is a web view.
pub fn is_web_view(surface: &str) -> bool {
    host_of(surface).is_some()
}

/// The scheme of `url`, lowercase.
fn scheme(url: &str) -> Option<String> {
    let (scheme, _) = url.split_once(':')?;
    Some(scheme.to_ascii_lowercase())
}

/// Whether a view's page, or a frame in it, may load `url` at all: the web's own schemes, what a
/// page makes itself (`data:`, `blob:`), an empty frame and Chromium's error page.
pub fn loads(url: &str) -> bool {
    matches!(
        scheme(url).as_deref(),
        Some("http" | "https" | "ws" | "wss" | "data" | "blob" | "about" | "chrome-error")
    )
}

/// Whether `url` is an address a view itself may show: http or https.
pub fn address(url: &str) -> bool {
    matches!(scheme(url).as_deref(), Some("http" | "https"))
}

/// The address a view reports for the page at `url`: its own for a web page, none for an empty
/// page or anything else it shows meanwhile.
pub fn shown_address(url: &str) -> Option<&str> {
    address(url).then_some(url)
}

/// What a view says when `url` did not load (`why`, Chromium's words): a plain page of its own, in
/// `language`, so the person reads what happened where the page would be.
fn failed_page(url: &str, why: &str, language: Language) -> String {
    let safe = |text: &str| {
        text.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
    };
    let failed = safe(&words::text(language, "desk.web.failed"));
    format!(
        "<!doctype html><html lang=\"{}\"><meta charset=\"utf-8\"><title>{failed}</title>\
         <body style=\"font: 15px system-ui; margin: 15vh auto; max-width: 34em; padding: 0 2em; \
         color: #444; background: #fff\"><h1 style=\"font-size: 20px; color: #111\">{failed}</h1>\
         <p style=\"word-break: break-all\">{}</p><p style=\"color: #777\">{}</p>",
        language.code(),
        safe(url),
        safe(why)
    )
}

/// The script that writes [`failed_page`] into the empty page Chromium puts where `url` did not
/// load. It is written there, not loaded as a page of its own, so the place in the view's history
/// stays the address's: a reload asks for it again and a step back leaves it. Any other page is
/// left alone: one the view went on to meanwhile, one that broke off part way.
pub fn write_failed(url: &str, why: &str, language: Language) -> String {
    let page = serde_json::Value::from(failed_page(url, why, language));
    format!(
        "if (location.href === \"{FAILED}\") {{ document.open(); document.write({page}); \
         document.close(); }}"
    )
}

/// The title of a view whose page's renderer ended, in `language`: the page has none any more.
pub fn stopped_title(language: Language) -> String {
    words::text(language, "desk.web.stopped")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_views_surface_names_its_windows_surface_and_is_no_app_host() {
        assert_eq!(surface_of("main.endue-browser"), "web:main.endue-browser");
        assert_eq!(
            host_of("web:main--2.endue-browser"),
            Some("main--2.endue-browser")
        );
        assert_eq!(host_of("web:"), None, "no window");
        assert_eq!(host_of("main.endue-browser"), None);
        assert_eq!(host_of("window:endue.browser"), None, "a window's own page");
        assert!(is_web_view("web:main.endue-browser"));
        // Nothing reads it as an app surface's host: no bridge caller, no relay.
        let parsed = desk_web::app_scheme::hosts::Host::parse(Some("web:main.endue-browser"));
        assert!(!matches!(
            parsed,
            Some(desk_web::app_scheme::hosts::Host::Surface { .. })
        ));
    }

    #[test]
    fn a_page_loads_the_web_and_nothing_of_the_desk() {
        for url in [
            "https://example.com/",
            "HTTP://example.com/a.png",
            "wss://example.com/socket",
            "data:image/png;base64,AAAA",
            "blob:https://example.com/1-2",
            "about:blank",
            "about:srcdoc",
            "chrome-error://chromewebdata/",
        ] {
            assert!(loads(url), "{url}");
        }
        for url in [
            "desk-app://app/index.html",
            "desk-app-surface://main.endue-notes/endue.notes/ui/index.html",
            "DESK-APP://main.endue-notes/_desk/app-sdk.js",
            "file:///etc/passwd",
            "devtools://devtools/bundled/inspector.html",
            "chrome://settings/",
            "view-source:https://example.com/",
            "javascript:alert(1)",
            "ftp://example.com/",
            "",
            "nocolon",
        ] {
            assert!(!loads(url), "{url}");
        }
    }

    #[test]
    fn a_views_own_address_is_http_or_https() {
        assert!(address("https://example.com/") && address("http://127.0.0.1:8787/"));
        for url in [
            "about:blank",
            "data:text/html,hi",
            "blob:https://example.com/1",
            "mailto:a@b.c",
        ] {
            assert!(!address(url), "{url}");
            assert_eq!(shown_address(url), None, "{url}");
        }
        assert_eq!(
            shown_address("https://example.com/a"),
            Some("https://example.com/a")
        );
    }

    /// The page [`write_failed`] writes, read back out of the script.
    fn written(script: &str) -> String {
        let (_, rest) = script.split_once("document.write(").unwrap();
        let mut read = serde_json::Deserializer::from_str(rest).into_iter::<String>();
        let page = read.next().unwrap().unwrap();
        assert_eq!(
            &rest[read.byte_offset()..],
            "); document.close(); }",
            "{script}"
        );
        page
    }

    #[test]
    fn a_failed_load_says_so_with_nothing_of_the_address_run() {
        let hostile =
            "https://example.com/</p><script>alert(\"1\")</script>\\\"+alert(2)+\"\u{2028}";
        let script = write_failed(hostile, "ERR_FAILED & co", Language::En);
        // Only in the page Chromium puts there: any other the view shows is left alone.
        assert!(
            script.starts_with("if (location.href === \"chrome-error://chromewebdata/\") {"),
            "{script}"
        );
        let page = written(&script);
        assert!(
            page.contains(
                "/&lt;/p&gt;&lt;script&gt;alert(\"1\")&lt;/script&gt;\\\"+alert(2)+\"\u{2028}</p>"
            ),
            "the address is text, not markup, and a string of the script's: {page}"
        );
        assert!(page.contains(">ERR_FAILED &amp; co</p>"), "{page}");
        assert!(!page.contains("<script"), "{page}");
        assert!(
            loads(FAILED) && !address(FAILED),
            "never the view's address"
        );
    }

    #[test]
    fn a_page_that_failed_or_stopped_says_so_in_the_desks_language() {
        for (language, code, failed, stopped) in [
            (
                Language::En,
                "en",
                "This page did not load",
                "This page stopped",
            ),
            (
                Language::Ko,
                "ko",
                "페이지를 불러오지 못했습니다",
                "페이지가 멈췄습니다",
            ),
        ] {
            let page = written(&write_failed("https://a.test/", "ERR_FAILED", language));
            assert!(
                page.starts_with(&format!("<!doctype html><html lang=\"{code}\">")),
                "{page}"
            );
            // Its title is the tab's, its heading what the person reads.
            assert!(page.contains(&format!("<title>{failed}</title>")), "{page}");
            assert!(page.contains(&format!(">{failed}</h1>")), "{page}");
            assert!(page.contains(">https://a.test/</p>"), "{page}");
            assert!(page.contains(">ERR_FAILED</p>"), "Chromium's own name");
            assert_eq!(stopped_title(language), stopped);
        }
    }
}
