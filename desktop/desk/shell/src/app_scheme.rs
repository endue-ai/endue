//! The `desk-app-surface` scheme in the CEF shell (#42): `desk_web::app_scheme` answers, with the
//! bundles this binary embeds; this adapts CEF's requests and resource handlers to it. Requests run
//! on CEF's IO thread; a file URL reads at most one 2 MiB part (ADR 0048). An app surface's
//! document at the top of a browser keeps its frame's sandbox, and the runtime's page frames no
//! app (`web_host::top`, #52, ADR 0160). A trial page's host is served from its trial's own files,
//! held in memory while it runs (`page_trial`, ADR 0958).

use std::sync::{Arc, Mutex};

use cef::*;
use desk_boot::report::terminal;
use desk_core::Core;
use desk_web::Reply;
use desk_web::app_scheme::{self, Bundled};
use http::header;

use crate::scheme::{ReplyHandler, Sending};
use crate::web_host::{relay, top};

/// Whether `url` is on an app surface's own host.
fn on_surface_host(url: &str) -> bool {
    relay::surface_host(url).is_some()
}

/// Whether `url`, asked for as a page (a browser's or a frame's), is a file of another app than
/// its surface host's: a library or an import serves a surface as a script or a sheet, never as the
/// page whose calls run as the surface's app. The desk's own `_desk/` files are no app's.
fn foreign_page(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("desk-app-surface://") else {
        return false;
    };
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    let host = host.split(':').next();
    let Some(desk_web::app_scheme::hosts::Host::Surface { app, .. }) =
        desk_web::app_scheme::hosts::Host::parse(host)
    else {
        return false;
    };
    let id = path.split(['/', '?', '#']).next().unwrap_or_default();
    !id.starts_with('_') && (id.contains('%') || id != app)
}

/// The SDK, the UI bundle and the shared sheets (`just build-sdk build-ui`, which `just build-shell`
/// runs first), and the palette's own files (`palette_assets.rs`).
static BUNDLED: Bundled = Bundled {
    sdk: include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../packages/app-sdk/dist/app-sdk.js"
    )),
    ui: include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../packages/ui/dist/ui.js"
    )),
    tokens: include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../packages/ui/dist/tokens.css"
    )),
    base: include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../packages/ui/dist/base.css"
    )),
    extra: crate::palette_assets::file,
};

/// Where the scheme's app files come from: the booted desk's core, or the surface probe's pages.
#[derive(Clone)]
pub enum Files {
    Core(Arc<Core>),
    Probe,
}

/// Serve `desk-app-surface` from `core`; call once the desk has booted.
pub fn register(core: Arc<Core>) {
    register_files(Files::Core(core));
}

/// Serve `desk-app-surface` from `files`.
pub fn register_files(files: Files) {
    let mut factory = AppSchemeFactory::new(files);
    register_scheme_handler_factory(Some(&app_scheme::SCHEME.into()), None, Some(&mut factory));
}

/// The answer to one request, as `desk_web` gives it, in the shell's reply shape.
fn answer(files: &Files, method: &str, url: &str, range: Option<&str>) -> Reply {
    let mut request = http::Request::builder().method(method).uri(url);
    if let Some(range) = range {
        request = request.header(header::RANGE, range);
    }
    let Ok(request) = request.body(Vec::new()) else {
        return Reply::status(400);
    };
    let response = match files {
        _ if let Some(trial) = crate::page_trial::files_for(url) => {
            app_scheme::respond(&request, &*trial, &BUNDLED)
        }
        Files::Core(core) => app_scheme::respond(&request, &**core, &BUNDLED),
        Files::Probe => app_scheme::respond(&request, &crate::probe::pages::Pages, &BUNDLED),
    };
    if cfg!(debug_assertions) {
        // What pages load and say is not for the log (ADR 0431).
        terminal(format_args!(
            "desk-app-surface: {} {url} {}",
            response.status().as_u16(),
            range.unwrap_or("-")
        ));
    }
    reply(response)
}

/// An `http` response as a reply: the type as the MIME type, the other headers as they are.
fn reply(response: http::Response<Vec<u8>>) -> Reply {
    let status = response.status().as_u16();
    let mut mime = "application/octet-stream".to_owned();
    let mut headers = Vec::new();
    for (name, value) in response.headers() {
        let value = value.to_str().unwrap_or_default().to_owned();
        if name == header::CONTENT_TYPE {
            mime = value;
        } else if name != header::CONTENT_LENGTH {
            headers.push((name.as_str().to_owned(), value));
        }
    }
    Reply {
        status,
        mime,
        headers,
        body: response.into_body(),
    }
}

contained! { wrap_scheme_handler_factory:
    struct AppSchemeFactory {
        files: Files,
    }

    impl SchemeHandlerFactory {
        fn create(
            &self,
            browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            _scheme_name: Option<&CefString>,
            request: Option<&mut Request>,
        ) -> Option<ResourceHandler> {
            let request = request?;
            let url = CefString::from(&request.url()).to_string();
            let kind = request.resource_type();
            let main = frame.is_some_and(|f| f.is_main() == 1);
            let surface = on_surface_host(&url);
            let browser = browser.map(|b| b.identifier()).unwrap_or(-1);
            let page = kind == ResourceType::MAIN_FRAME || kind == ResourceType::SUB_FRAME;
            let reply = if top::framed_in_page(browser, main, kind == ResourceType::SUB_FRAME, surface)
                || (page && foreign_page(&url))
            {
                top::refused()
            } else {
                let method = CefString::from(&request.method()).to_string();
                let range = CefString::from(&request.header_by_name(Some(&"Range".into()))).to_string();
                let range = (!range.is_empty()).then_some(range);
                let mut reply = answer(&self.files, &method, &url, range.as_deref());
                // An app surface's document at the top of a browser keeps its frame's sandbox (#52).
                if surface && main && kind == ResourceType::MAIN_FRAME {
                    top::sandbox_top(&mut reply);
                }
                reply
            };
            Some(ReplyHandler::new(Arc::new(Mutex::new(Sending { reply, sent: 0 }))))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{foreign_page, reply};

    #[test]
    fn a_surface_shows_only_its_own_apps_pages() {
        let on = "desk-app-surface://main.endue-notes";
        assert!(!foreign_page(&format!("{on}/endue.notes/ui/index.html")));
        assert!(!foreign_page(&format!("{on}/_desk/sdk.js")));
        assert!(foreign_page(&format!("{on}/endue.formats/lib/page.html")));
        assert!(foreign_page(&format!("{on}/%65ndue.notes/ui/index.html")));
        // The shared host and other schemes are another check's.
        assert!(!foreign_page(
            "desk-app-surface://localhost/_desk/palette/index.html"
        ));
        assert!(!foreign_page("desk-app://app/index.html"));
    }

    #[test]
    fn a_response_becomes_a_reply_with_its_type_apart() {
        let response = http::Response::builder()
            .status(206)
            .header("Content-Type", "video/mp4")
            .header("Content-Range", "bytes 0-9/100")
            .header("Content-Length", "10")
            .body(vec![0u8; 10])
            .unwrap();
        let reply = reply(response);
        assert_eq!(reply.status, 206);
        assert_eq!(reply.mime, "video/mp4");
        assert!(
            reply
                .headers
                .iter()
                .any(|(n, v)| n == "content-range" && v == "bytes 0-9/100")
        );
        assert!(reply.headers.iter().all(|(n, _)| n != "content-length"));
        assert_eq!(reply.body.len(), 10);
    }
}
