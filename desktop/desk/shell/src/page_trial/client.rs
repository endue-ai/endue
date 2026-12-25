//! The client of a trial page's browser (ADR 0958). It answers no process message (no bridge call,
//! no post, no ask for frames). Its page goes nowhere but its own host and loads nothing but from
//! the app scheme, `data:` and `blob:`. A popup opens nothing. Script dialogs are suppressed, no
//! file is picked, and nothing a page prompts for is given, as for a web view's page
//! (`web_host/web_refusals.rs`, kept apart from the compositor's code). Its paints are kept, its
//! report line and a failed load are told to the waiting call, and nothing it says goes to the log.

// `wrap_client!` makes a constructor with one argument per field.
#![allow(clippy::too_many_arguments)]

use std::sync::mpsc::Sender;

use cef::*;

use super::{Heard, REPORT, Shared, kept};

/// The most of a report line that is read.
const REPORT_MOST: usize = 64 << 10;

fn text(value: Option<&CefString>) -> String {
    value.map(|t| t.to_string()).unwrap_or_default()
}

/// Whether a trial page may load `url`: the app scheme, or what the page made itself.
fn loads(url: &str) -> bool {
    ["desk-app-surface:", "data:", "blob:"]
        .iter()
        .any(|scheme| url.starts_with(scheme))
}

/// Whether a trial page on `host` may go to `url`: only to its own host.
fn stays(host: &str, url: &str) -> bool {
    url.strip_prefix("desk-app-surface://")
        .and_then(|rest| rest.strip_prefix(host))
        .is_some_and(|rest| rest.starts_with('/'))
}

/// The report in a console line, if it is one, cut to `REPORT_MOST` bytes.
fn report_in(line: &str) -> Option<String> {
    let report = line.strip_prefix(REPORT)?;
    let mut end = report.len().min(REPORT_MOST);
    while !report.is_char_boundary(end) {
        end -= 1;
    }
    Some(report[..end].to_owned())
}

contained! { wrap_render_handler:
    pub struct TrialRender {
        size: (u32, u32),
        shared: Shared,
        tell: Sender<Heard>,
    }

    impl RenderHandler {
        fn view_rect(&self, _browser: Option<&mut Browser>, rect: Option<&mut Rect>) {
            if let Some(rect) = rect {
                *rect = Rect {
                    x: 0,
                    y: 0,
                    width: self.size.0.try_into().unwrap_or(i32::MAX),
                    height: self.size.1.try_into().unwrap_or(i32::MAX),
                };
            }
        }

        // A scale of one: the picture is the size the app declares.
        fn screen_info(&self, _browser: Option<&mut Browser>, info: Option<&mut ScreenInfo>) -> ::std::os::raw::c_int {
            let Some(info) = info else { return 0 };
            info.device_scale_factor = 1.0;
            let rect = Rect {
                x: 0,
                y: 0,
                width: self.size.0.try_into().unwrap_or(i32::MAX),
                height: self.size.1.try_into().unwrap_or(i32::MAX),
            };
            (info.rect, info.available_rect) = (rect.clone(), rect);
            1
        }

        // CEF's C signature hands a raw buffer; it holds `width` x `height` BGRA pixels.
        #[allow(clippy::not_unsafe_ptr_arg_deref)]
        fn on_paint(
            &self,
            _browser: Option<&mut Browser>,
            type_: PaintElementType,
            _dirty_rects: Option<&[Rect]>,
            buffer: *const u8,
            width: ::std::os::raw::c_int,
            height: ::std::os::raw::c_int,
        ) {
            if type_ != PaintElementType::VIEW || buffer.is_null() || width <= 0 || height <= 0 {
                return;
            }
            let (w, h) = (width.unsigned_abs(), height.unsigned_abs());
            let (Ok(columns), Ok(rows)) = (usize::try_from(w), usize::try_from(h)) else {
                return;
            };
            // SAFETY: CEF hands `width * height` BGRA pixels, valid for this call.
            #[allow(unsafe_code)]
            let pixels = unsafe { std::slice::from_raw_parts(buffer, columns * rows * 4) };
            kept(&self.shared).paint = Some((w, h, pixels.to_vec()));
            let _ = self.tell.send(Heard::Painted);
        }
    }
}

contained! { wrap_display_handler:
    pub struct TrialDisplay {
        tell: Sender<Heard>,
    }

    impl DisplayHandler {
        // The page's report, and nothing else it says, which is not for the log (ADR 0431).
        fn on_console_message(
            &self,
            _browser: Option<&mut Browser>,
            _level: LogSeverity,
            message: Option<&CefString>,
            _source: Option<&CefString>,
            _line: ::std::os::raw::c_int,
        ) -> ::std::os::raw::c_int {
            if let Some(report) = report_in(&text(message)) {
                let _ = self.tell.send(Heard::Report(report));
            }
            1
        }
    }
}

contained! { wrap_load_handler:
    pub struct TrialLoad {
        tell: Sender<Heard>,
    }

    impl LoadHandler {
        fn on_load_error(
            &self,
            _browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            error_code: Errorcode,
            error_text: Option<&CefString>,
            _failed_url: Option<&CefString>,
        ) {
            let code = *error_code.as_ref();
            // A load that was stopped is no failure.
            if frame.is_some_and(|f| f.is_main() == 1) && code != sys::cef_errorcode_t::ERR_ABORTED {
                let why = format!("{} ({code:?})", text(error_text));
                let _ = self.tell.send(Heard::Unloaded(why));
            }
        }
    }
}

contained! { wrap_life_span_handler:
    pub struct TrialLife {
        shared: Shared,
    }

    impl LifeSpanHandler {
        #[allow(clippy::too_many_arguments)]
        fn on_before_popup(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _popup_id: ::std::os::raw::c_int,
            _target_url: Option<&CefString>,
            _target_frame_name: Option<&CefString>,
            _target_disposition: WindowOpenDisposition,
            _user_gesture: ::std::os::raw::c_int,
            _popup_features: Option<&PopupFeatures>,
            _window_info: Option<&mut WindowInfo>,
            _client: Option<&mut Option<Client>>,
            _settings: Option<&mut BrowserSettings>,
            _extra_info: Option<&mut Option<DictionaryValue>>,
            _no_javascript_access: Option<&mut ::std::os::raw::c_int>,
        ) -> ::std::os::raw::c_int {
            1
        }

        fn on_after_created(&self, browser: Option<&mut Browser>) {
            if let Some(browser) = browser {
                kept(&self.shared).browser = Some(browser.clone());
            }
        }

        fn on_before_close(&self, _browser: Option<&mut Browser>) {
            kept(&self.shared).browser = None;
        }
    }
}

contained! { wrap_resource_request_handler:
    pub struct TrialLoads;

    impl ResourceRequestHandler {
        fn on_before_resource_load(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            _callback: Option<&mut Callback>,
        ) -> ReturnValue {
            let url = request.map(|r| CefString::from(&r.url()).to_string()).unwrap_or_default();
            if loads(&url) { ReturnValue::CONTINUE } else { ReturnValue::CANCEL }
        }
    }
}

contained! { wrap_request_handler:
    pub struct TrialRequests {
        host: String,
        tell: Sender<Heard>,
    }

    impl RequestHandler {
        fn on_before_browse(
            &self,
            _browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            _user_gesture: ::std::os::raw::c_int,
            _is_redirect: ::std::os::raw::c_int,
        ) -> ::std::os::raw::c_int {
            if frame.is_none_or(|f| f.is_main() != 1) {
                return 0;
            }
            let url = request.map(|r| CefString::from(&r.url()).to_string()).unwrap_or_default();
            i32::from(!stays(&self.host, &url))
        }

        fn on_open_urlfrom_tab(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _target_url: Option<&CefString>,
            _target_disposition: WindowOpenDisposition,
            _user_gesture: ::std::os::raw::c_int,
        ) -> ::std::os::raw::c_int {
            1
        }

        fn on_render_process_terminated(
            &self,
            _browser: Option<&mut Browser>,
            _status: TerminationStatus,
            _error_code: ::std::os::raw::c_int,
            _error_string: Option<&CefString>,
        ) {
            let _ = self.tell.send(Heard::Unloaded("its renderer stopped".to_owned()));
        }

        fn resource_request_handler(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _request: Option<&mut Request>,
            _is_navigation: ::std::os::raw::c_int,
            _is_download: ::std::os::raw::c_int,
            _request_initiator: Option<&CefString>,
            _disable_default_handling: Option<&mut ::std::os::raw::c_int>,
        ) -> Option<ResourceRequestHandler> {
            Some(TrialLoads::new())
        }
    }
}

contained! { wrap_jsdialog_handler:
    pub struct TrialDialogs;

    impl JsdialogHandler {
        fn on_jsdialog(
            &self,
            _browser: Option<&mut Browser>,
            _origin_url: Option<&CefString>,
            _dialog_type: JsdialogType,
            _message_text: Option<&CefString>,
            _default_prompt_text: Option<&CefString>,
            _callback: Option<&mut JsdialogCallback>,
            suppress_message: Option<&mut ::std::os::raw::c_int>,
        ) -> ::std::os::raw::c_int {
            if let Some(suppress) = suppress_message {
                *suppress = 1;
            }
            0
        }

        fn on_before_unload_dialog(
            &self,
            _browser: Option<&mut Browser>,
            _message_text: Option<&CefString>,
            _is_reload: ::std::os::raw::c_int,
            callback: Option<&mut JsdialogCallback>,
        ) -> ::std::os::raw::c_int {
            if let Some(callback) = callback {
                callback.cont(1, None);
            }
            1
        }
    }
}

contained! { wrap_dialog_handler:
    pub struct TrialFiles;

    impl DialogHandler {
        fn on_file_dialog(
            &self,
            _browser: Option<&mut Browser>,
            _mode: FileDialogMode,
            _title: Option<&CefString>,
            _default_file_path: Option<&CefString>,
            _accept_filters: Option<&mut CefStringList>,
            _accept_extensions: Option<&mut CefStringList>,
            _accept_descriptions: Option<&mut CefStringList>,
            callback: Option<&mut FileDialogCallback>,
        ) -> ::std::os::raw::c_int {
            if let Some(callback) = callback {
                callback.cancel();
            }
            1
        }
    }
}

contained! { wrap_permission_handler:
    pub struct TrialPermissions;

    impl PermissionHandler {
        fn on_request_media_access_permission(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _requesting_origin: Option<&CefString>,
            _requested_permissions: u32,
            callback: Option<&mut MediaAccessCallback>,
        ) -> ::std::os::raw::c_int {
            if let Some(callback) = callback {
                callback.cancel();
            }
            1
        }

        fn on_show_permission_prompt(
            &self,
            _browser: Option<&mut Browser>,
            _prompt_id: u64,
            _requesting_origin: Option<&CefString>,
            _requested_permissions: u32,
            callback: Option<&mut PermissionPromptCallback>,
        ) -> ::std::os::raw::c_int {
            if let Some(callback) = callback {
                let deny = sys::cef_permission_request_result_t::CEF_PERMISSION_RESULT_DENY;
                callback.cont(PermissionRequestResult::from(deny));
            }
            1
        }
    }
}

contained! { wrap_client:
    pub struct TrialClient {
        render: RenderHandler,
        display: DisplayHandler,
        life_span: LifeSpanHandler,
        load: LoadHandler,
        requests: RequestHandler,
        dialogs: JsdialogHandler,
        files: DialogHandler,
        permissions: PermissionHandler,
    }

    impl Client {
        fn render_handler(&self) -> Option<RenderHandler> {
            Some(self.render.clone())
        }

        fn display_handler(&self) -> Option<DisplayHandler> {
            Some(self.display.clone())
        }

        fn life_span_handler(&self) -> Option<LifeSpanHandler> {
            Some(self.life_span.clone())
        }

        fn load_handler(&self) -> Option<LoadHandler> {
            Some(self.load.clone())
        }

        fn request_handler(&self) -> Option<RequestHandler> {
            Some(self.requests.clone())
        }

        fn jsdialog_handler(&self) -> Option<JsdialogHandler> {
            Some(self.dialogs.clone())
        }

        fn dialog_handler(&self) -> Option<DialogHandler> {
            Some(self.files.clone())
        }

        fn permission_handler(&self) -> Option<PermissionHandler> {
            Some(self.permissions.clone())
        }

        // Whatever its renderer sends, the desk hears none of it.
        fn on_process_message_received(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _source_process: ProcessId,
            _message: Option<&mut ProcessMessage>,
        ) -> ::std::os::raw::c_int {
            0
        }
    }
}

/// A trial's browser, to open: its host, its size, what it keeps and whom it tells.
pub struct Opened {
    pub host: String,
    pub size: (u32, u32),
    pub shared: Shared,
    pub tell: Sender<Heard>,
}

/// Open the trial's browser at `url`, windowless and painted in software. Call on the event loop.
pub fn open(opened: Opened, url: &str) {
    let Opened {
        host,
        size,
        shared,
        tell,
    } = opened;
    let mut client = TrialClient::new(
        TrialRender::new(size, shared.clone(), tell.clone()),
        TrialDisplay::new(tell.clone()),
        TrialLife::new(shared),
        TrialLoad::new(tell.clone()),
        TrialRequests::new(host, tell.clone()),
        TrialDialogs::new(),
        TrialFiles::new(),
        TrialPermissions::new(),
    );
    let info = WindowInfo {
        windowless_rendering_enabled: 1,
        shared_texture_enabled: 0,
        external_begin_frame_enabled: 0,
        ..Default::default()
    };
    // White where the page paints nothing, as a browser's window is.
    let settings = BrowserSettings {
        windowless_frame_rate: 30,
        background_color: 0xFFFF_FFFF,
        ..Default::default()
    };
    // The renderer gives a web view's pages nothing of the desk's: no bridge, no shim.
    let mut extra = dictionary_value_create();
    if let Some(extra) = &extra {
        extra.set_bool(Some(&crate::renderer::WEB_VIEW.into()), 1);
    }
    let made = browser_host_create_browser(
        Some(&info),
        Some(&mut client),
        Some(&url.into()),
        Some(&settings),
        extra.as_mut(),
        None,
    );
    if made != 1 {
        let _ = tell.send(Heard::Failed(
            "the trial page's browser did not open".to_owned(),
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::{loads, report_in, stays};

    #[test]
    fn a_trial_page_loads_only_from_the_app_scheme_and_what_it_made() {
        assert!(loads(
            "desk-app-surface://desk-trial-1.local-a/local.a/x.js"
        ));
        assert!(loads("data:image/png;base64,AAAA"));
        assert!(loads("blob:desk-app-surface://x/1"));
        assert!(!loads("https://example.com/x.js"));
        assert!(!loads("http://localhost:1/"));
        assert!(!loads("file:///etc/hosts"));
    }

    #[test]
    fn a_trial_page_goes_only_to_its_own_host() {
        let host = "desk-trial-1.local-a";
        assert!(stays(
            host,
            "desk-app-surface://desk-trial-1.local-a/local.a/index.html"
        ));
        assert!(!stays(
            host,
            "desk-app-surface://desk-trial-1.local-ab/local.ab/index.html"
        ));
        assert!(!stays(
            host,
            "desk-app-surface://main.local-a/local.a/index.html"
        ));
        assert!(!stays(
            host,
            "desk-app-surface://localhost/_desk/palette/index.html"
        ));
        assert!(!stays(host, "https://desk-trial-1.local-a/"));
    }

    #[test]
    fn a_report_is_the_line_after_its_mark_cut_to_its_most() {
        assert_eq!(
            report_in("desk.trial {\"a\":1}").as_deref(),
            Some("{\"a\":1}")
        );
        assert_eq!(report_in("hello"), None);
        assert_eq!(report_in(" desk.trial {}"), None);
        let long = format!("desk.trial {}", "가".repeat(30_000));
        let cut = report_in(&long).unwrap();
        assert!(cut.len() <= 64 << 10 && cut.chars().all(|c| c == '가'));
    }
}
