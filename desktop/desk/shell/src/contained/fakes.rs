//! What CEF hands a method, for tests, which have no CEF. The binding calls each method of one of
//! CEF's objects through a pointer in its C struct, and answers a default where there is none; it
//! counts references the same way. So a fake is that struct with only the pointers a test needs,
//! which write down what was asked of it. None is ever freed. A string of CEF's needs its library.
#![allow(unsafe_code)]

use std::os::raw::c_int;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use cef::rc::ConvertReturnValue;
use cef::sys::{
    _cef_browser_host_t, _cef_browser_t, _cef_file_dialog_callback_t, _cef_frame_t,
    _cef_jsdialog_callback_t, _cef_media_access_callback_t, _cef_menu_model_t,
    _cef_permission_prompt_callback_t, _cef_rect_t, _cef_response_t,
    _cef_run_context_menu_callback_t, cef_errorcode_t, cef_permission_request_result_t,
    cef_string_t,
};
use cef::*;

/// What was asked of a fake, in order.
#[derive(Clone, Default)]
pub(crate) struct Asked(Arc<Mutex<Vec<String>>>);

impl Asked {
    fn hear(&self, what: impl Into<String>) {
        self.0.lock().unwrap().push(what.into());
    }

    /// What was asked since the last time.
    pub fn taken(&self) -> Vec<String> {
        std::mem::take(&mut *self.0.lock().unwrap())
    }
}

/// CEF's struct, and after it what the fake keeps: a pointer to the one is a pointer to both.
#[repr(C)]
struct Fake<R, T> {
    raw: R,
    its: T,
}

/// A fake with no methods but those `methods` sets.
fn fake<R, T>(its: T, methods: impl FnOnce(&mut R)) -> *mut R {
    // SAFETY: each `R` here is a C struct of sizes and optional pointers, which may all be zero.
    let mut raw: R = unsafe { std::mem::zeroed() };
    methods(&mut raw);
    Box::into_raw(Box::new(Fake { raw, its })).cast()
}

/// What the fake at `raw` keeps.
///
/// # Safety
/// `raw` is from `fake::<R, T>`.
unsafe fn its<'a, R, T>(raw: *mut R) -> &'a T {
    // SAFETY: `fake` made a `Fake<R, T>` there, whose first field is the `R`, and never frees it.
    unsafe { &(*raw.cast::<Fake<R, T>>()).its }
}

/// A browser that knows its identifier, whether it is open, and its host.
#[derive(Clone)]
pub(crate) struct FakeBrowser {
    pub browser: Browser,
    pub asked: Asked,
    open: Arc<AtomicBool>,
}

struct Its {
    id: i32,
    open: Arc<AtomicBool>,
    host: *mut _cef_browser_host_t,
}

impl FakeBrowser {
    pub fn new(id: i32) -> FakeBrowser {
        unsafe extern "C" fn identifier(raw: *mut _cef_browser_t) -> c_int {
            unsafe { its::<_, Its>(raw) }.id
        }
        unsafe extern "C" fn valid(raw: *mut _cef_browser_t) -> c_int {
            let its = unsafe { its::<_, Its>(raw) };
            c_int::from(its.open.load(Ordering::SeqCst))
        }
        unsafe extern "C" fn host(raw: *mut _cef_browser_t) -> *mut _cef_browser_host_t {
            unsafe { its::<_, Its>(raw) }.host
        }
        unsafe extern "C" fn close(raw: *mut _cef_browser_host_t, force: c_int) {
            unsafe { its::<_, Asked>(raw) }.hear(format!("close {force}"));
        }
        let (asked, open) = (Asked::default(), Arc::new(AtomicBool::new(true)));
        let its = Its {
            id,
            open: Arc::clone(&open),
            host: fake(asked.clone(), |raw: &mut _cef_browser_host_t| {
                raw.close_browser = Some(close);
            }),
        };
        let browser = fake(its, |raw: &mut _cef_browser_t| {
            raw.get_identifier = Some(identifier);
            raw.is_valid = Some(valid);
            raw.get_host = Some(host);
        });
        FakeBrowser {
            browser: browser.wrap_result(),
            asked,
            open,
        }
    }

    /// `OnBeforeClose` was called: CEF says from then on that it is not valid.
    pub fn close(&self) {
        self.open.store(false, Ordering::SeqCst);
    }
}

/// The rectangle CEF has once it asked `views` for one, as CEF asks: the binding's own way to
/// call it keeps what is written.
pub(crate) fn view_rect(views: &RenderHandler, page: &FakeBrowser) -> [c_int; 4] {
    let raw = views.get_raw();
    let mut rect = _cef_rect_t {
        x: 5,
        y: 6,
        width: 7,
        height: 8,
    };
    // SAFETY: the binding made `raw` and its method, and both live as long as `views`.
    unsafe { (*raw).get_view_rect.unwrap()(raw, page.browser.get_raw(), &mut rect) };
    [rect.x, rect.y, rect.width, rect.height]
}

/// A frame of `page`.
pub(crate) fn frame(page: &FakeBrowser) -> Frame {
    unsafe extern "C" fn browser(raw: *mut _cef_frame_t) -> *mut _cef_browser_t {
        unsafe { its::<_, FakeBrowser>(raw) }.browser.get_raw()
    }
    fake(page.clone(), |raw: &mut _cef_frame_t| {
        raw.get_browser = Some(browser);
    })
    .wrap_result()
}

pub(crate) fn dialog(asked: &Asked) -> JsdialogCallback {
    unsafe extern "C" fn cont(
        raw: *mut _cef_jsdialog_callback_t,
        success: c_int,
        text: *const cef_string_t,
    ) {
        let with = if text.is_null() { "no text" } else { "text" };
        unsafe { its::<_, Asked>(raw) }.hear(format!("cont {success}, {with}"));
    }
    fake(asked.clone(), |raw: &mut _cef_jsdialog_callback_t| {
        raw.cont = Some(cont);
    })
    .wrap_result()
}

pub(crate) fn file_dialog(asked: &Asked) -> FileDialogCallback {
    unsafe extern "C" fn cancel(raw: *mut _cef_file_dialog_callback_t) {
        unsafe { its::<_, Asked>(raw) }.hear("cancel");
    }
    fake(asked.clone(), |raw: &mut _cef_file_dialog_callback_t| {
        raw.cancel = Some(cancel);
    })
    .wrap_result()
}

pub(crate) fn media(asked: &Asked) -> MediaAccessCallback {
    unsafe extern "C" fn cancel(raw: *mut _cef_media_access_callback_t) {
        unsafe { its::<_, Asked>(raw) }.hear("cancel");
    }
    fake(asked.clone(), |raw: &mut _cef_media_access_callback_t| {
        raw.cancel = Some(cancel);
    })
    .wrap_result()
}

pub(crate) fn prompt(asked: &Asked) -> PermissionPromptCallback {
    unsafe extern "C" fn cont(
        raw: *mut _cef_permission_prompt_callback_t,
        result: cef_permission_request_result_t,
    ) {
        unsafe { its::<_, Asked>(raw) }.hear(format!("{result:?}"));
    }
    fake(
        asked.clone(),
        |raw: &mut _cef_permission_prompt_callback_t| {
            raw.cont = Some(cont);
        },
    )
    .wrap_result()
}

pub(crate) fn menu_run(asked: &Asked) -> RunContextMenuCallback {
    unsafe extern "C" fn cancel(raw: *mut _cef_run_context_menu_callback_t) {
        unsafe { its::<_, Asked>(raw) }.hear("cancel");
    }
    fake(
        asked.clone(),
        |raw: &mut _cef_run_context_menu_callback_t| {
            raw.cancel = Some(cancel);
        },
    )
    .wrap_result()
}

pub(crate) fn menu(asked: &Asked) -> MenuModel {
    unsafe extern "C" fn clear(raw: *mut _cef_menu_model_t) -> c_int {
        unsafe { its::<_, Asked>(raw) }.hear("clear");
        1
    }
    fake(asked.clone(), |raw: &mut _cef_menu_model_t| {
        raw.clear = Some(clear);
    })
    .wrap_result()
}

pub(crate) fn response(asked: &Asked) -> Response {
    unsafe extern "C" fn set_error(raw: *mut _cef_response_t, error: cef_errorcode_t) {
        unsafe { its::<_, Asked>(raw) }.hear(format!("{error:?}"));
    }
    fake(asked.clone(), |raw: &mut _cef_response_t| {
        raw.set_error = Some(set_error);
    })
    .wrap_result()
}
