//! What each method that decides answers after a panic, and how it leaves the callback object it
//! was given. So do the methods that answer nothing but whose default would let something through.

use std::os::raw::c_int;

use cef::*;

use super::super::fakes::{self, Asked, FakeBrowser};
use super::super::tests_guard;
use super::{ends, jobs, later};
use crate::web_host::top;

contained! { wrap_life_span_handler:
    struct Popups;

    impl LifeSpanHandler {
        #[allow(clippy::too_many_arguments)]
        fn on_before_popup(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _popup_id: c_int,
            _target_url: Option<&CefString>,
            _target_frame_name: Option<&CefString>,
            _target_disposition: WindowOpenDisposition,
            _user_gesture: c_int,
            _popup_features: Option<&PopupFeatures>,
            _window_info: Option<&mut WindowInfo>,
            _client: Option<&mut Option<Client>>,
            _settings: Option<&mut BrowserSettings>,
            _extra_info: Option<&mut Option<DictionaryValue>>,
            _no_javascript_access: Option<&mut c_int>,
        ) -> c_int {
            panic!("a test")
        }
    }
}

contained! { wrap_request_handler:
    struct Navigations;

    impl RequestHandler {
        fn on_before_browse(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _request: Option<&mut Request>,
            _user_gesture: c_int,
            _is_redirect: c_int,
        ) -> c_int {
            panic!("a test")
        }

        fn on_open_urlfrom_tab(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _target_url: Option<&CefString>,
            _target_disposition: WindowOpenDisposition,
            _user_gesture: c_int,
        ) -> c_int {
            panic!("a test")
        }
    }
}

contained! { wrap_resource_request_handler:
    struct Requests;

    impl ResourceRequestHandler {
        fn on_before_resource_load(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _request: Option<&mut Request>,
            _callback: Option<&mut Callback>,
        ) -> ReturnValue {
            panic!("a test")
        }
    }
}

contained! { wrap_drag_handler:
    struct Drops;

    impl DragHandler {
        fn on_drag_enter(
            &self,
            _browser: Option<&mut Browser>,
            _drag_data: Option<&mut DragData>,
            _mask: DragOperationsMask,
        ) -> c_int {
            panic!("a test")
        }
    }
}

contained! { wrap_jsdialog_handler:
    struct Dialogs;

    impl JsdialogHandler {
        fn on_jsdialog(
            &self,
            _browser: Option<&mut Browser>,
            _origin_url: Option<&CefString>,
            _dialog_type: JsdialogType,
            _message_text: Option<&CefString>,
            _default_prompt_text: Option<&CefString>,
            _callback: Option<&mut JsdialogCallback>,
            _suppress_message: Option<&mut c_int>,
        ) -> c_int {
            panic!("a test")
        }

        fn on_before_unload_dialog(
            &self,
            _browser: Option<&mut Browser>,
            _message_text: Option<&CefString>,
            _is_reload: c_int,
            _callback: Option<&mut JsdialogCallback>,
        ) -> c_int {
            panic!("a test")
        }
    }
}

contained! { wrap_dialog_handler:
    struct Files;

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
            _callback: Option<&mut FileDialogCallback>,
        ) -> c_int {
            panic!("a test")
        }
    }
}

contained! { wrap_permission_handler:
    struct Permissions;

    impl PermissionHandler {
        fn on_request_media_access_permission(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _requesting_origin: Option<&CefString>,
            _requested_permissions: u32,
            _callback: Option<&mut MediaAccessCallback>,
        ) -> c_int {
            panic!("a test")
        }

        fn on_show_permission_prompt(
            &self,
            _browser: Option<&mut Browser>,
            _prompt_id: u64,
            _requesting_origin: Option<&CefString>,
            _requested_permissions: u32,
            _callback: Option<&mut PermissionPromptCallback>,
        ) -> c_int {
            panic!("a test")
        }
    }
}

contained! { wrap_context_menu_handler:
    struct Menus;

    impl ContextMenuHandler {
        fn on_before_context_menu(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _params: Option<&mut ContextMenuParams>,
            _model: Option<&mut MenuModel>,
        ) {
            panic!("a test")
        }

        fn run_context_menu(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _params: Option<&mut ContextMenuParams>,
            _model: Option<&mut MenuModel>,
            _callback: Option<&mut RunContextMenuCallback>,
        ) -> c_int {
            panic!("a test")
        }
    }
}

contained! { wrap_scheme_handler_factory:
    struct Schemes;

    impl SchemeHandlerFactory {
        fn create(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _scheme_name: Option<&CefString>,
            _request: Option<&mut Request>,
        ) -> Option<ResourceHandler> {
            panic!("a test")
        }
    }
}

contained! { wrap_resource_handler:
    struct Replies;

    impl ResourceHandler {
        fn open(
            &self,
            _request: Option<&mut Request>,
            _handle_request: Option<&mut c_int>,
            _callback: Option<&mut Callback>,
        ) -> c_int {
            panic!("a test")
        }

        fn response_headers(
            &self,
            _response: Option<&mut Response>,
            _response_length: Option<&mut i64>,
            _redirect_url: Option<&mut CefString>,
        ) {
            panic!("a test")
        }

        fn skip(
            &self,
            _bytes_to_skip: i64,
            _bytes_skipped: Option<&mut i64>,
            _callback: Option<&mut ResourceSkipCallback>,
        ) -> c_int {
            panic!("a test")
        }

        fn read(
            &self,
            _data_out: *mut u8,
            _bytes_to_read: c_int,
            _bytes_read: Option<&mut c_int>,
            _callback: Option<&mut ResourceReadCallback>,
        ) -> c_int {
            panic!("a test")
        }
    }
}

contained! { wrap_render_handler:
    struct Views;

    impl RenderHandler {
        fn view_rect(&self, _browser: Option<&mut Browser>, _rect: Option<&mut Rect>) {
            panic!("a test")
        }
    }
}

#[test]
fn a_callback_that_decides_refuses_after_a_panic() {
    tests_guard(ends, later);
    let asked = Asked::default();
    let page = &mut FakeBrowser::new(7).browser;

    // A popup, a navigation, another one in a new tab, a drop of the OS's, and a request.
    let place = WindowOpenDisposition::default();
    #[rustfmt::skip]
    let popup = Popups::new().on_before_popup(
        Some(page), None, 1, None, None, place, 1, None, None, None, None, None, None,
    );
    assert_eq!(popup, 1);
    let pages = Navigations::new();
    assert_eq!(pages.on_before_browse(Some(page), None, None, 1, 0), 1);
    assert_eq!(
        pages.on_open_urlfrom_tab(Some(page), None, None, place, 1),
        1
    );
    let drop = Drops::new().on_drag_enter(Some(page), None, DragOperationsMask::default());
    assert_eq!(drop, 1);
    let load = Requests::new().on_before_resource_load(Some(page), None, None, None);
    assert_eq!(load, ReturnValue::CANCEL);

    // A page's dialog does not show, and its own question whether to leave is answered yes.
    let (dialogs, mut callback, mut suppress) = (Dialogs::new(), fakes::dialog(&asked), 0);
    #[rustfmt::skip]
    let dialog = dialogs.on_jsdialog(
        Some(page), None, JsdialogType::default(), None, None, Some(&mut callback), Some(&mut suppress),
    );
    assert_eq!((dialog, suppress), (0, 1));
    assert_eq!(asked.taken(), [""; 0], "what is suppressed is not ended");
    let leave = dialogs.on_before_unload_dialog(Some(page), None, 0, Some(&mut callback));
    assert_eq!(leave, 1);
    assert_eq!(asked.taken(), ["cont 1, no text"]);

    // A file, a microphone or a camera, and anything that is asked for.
    #[rustfmt::skip]
    let file = Files::new().on_file_dialog(
        Some(page), FileDialogMode::default(), None, None, None, None, None, Some(&mut fakes::file_dialog(&asked)),
    );
    assert_eq!((file, asked.taken()), (1, vec!["cancel".to_owned()]));
    let (permissions, mut media) = (Permissions::new(), fakes::media(&asked));
    let media =
        permissions.on_request_media_access_permission(Some(page), None, None, 1, Some(&mut media));
    assert_eq!((media, asked.taken()), (1, vec!["cancel".to_owned()]));
    let mut prompt = fakes::prompt(&asked);
    let prompt = permissions.on_show_permission_prompt(Some(page), 1, None, 1, Some(&mut prompt));
    assert_eq!(prompt, 1);
    assert_eq!(asked.taken(), ["CEF_PERMISSION_RESULT_DENY"]);

    // No menu of CEF's.
    let (menus, mut model) = (Menus::new(), fakes::menu(&asked));
    menus.on_before_context_menu(Some(page), None, None, Some(&mut model));
    assert_eq!(asked.taken(), ["clear"]);
    let mut run = fakes::menu_run(&asked);
    let run = menus.run_context_menu(Some(page), None, None, Some(&mut model), Some(&mut run));
    assert_eq!((run, asked.taken()), (1, vec!["cancel".to_owned()]));

    // A scheme's reply is a refusal, which has no body.
    let reply = Schemes::new().create(Some(page), None, None, None);
    let reply = reply.expect("without a reply, CEF looks for one elsewhere");
    let (mut handled, mut buffer, mut count) = (0, [0; 8], -1);
    assert_eq!(reply.open(None, Some(&mut handled), None), 1);
    assert_eq!(handled, 1);
    let read = reply.read(buffer.as_mut_ptr(), 8, Some(&mut count), None);
    assert_eq!((read, count, top::refused().status), (0, 0, 403));

    // A reply that cannot go on fails: it is not sent as if it had no headers.
    let (reply, mut handled, mut count, mut skipped, mut length) = (Replies::new(), 0, 9, 9, 9);
    assert_eq!(reply.open(None, Some(&mut handled), None), 0);
    assert_eq!(handled, 1);
    let mut response = fakes::response(&asked);
    reply.response_headers(Some(&mut response), Some(&mut length), None);
    assert_eq!(asked.taken(), ["ERR_FAILED"]);
    assert_eq!(length, 0);
    assert_eq!(reply.skip(4, Some(&mut skipped), None), 0);
    assert_eq!(skipped, -2);
    let read = reply.read(buffer.as_mut_ptr(), 8, Some(&mut count), None);
    assert_eq!((read, count), (0, -2));

    let rect = fakes::view_rect(&Views::new(), &FakeBrowser::new(7));
    assert_eq!(rect, [0, 0, 1, 1]);
    assert_eq!(jobs(), 18, "each was a panic");
}
