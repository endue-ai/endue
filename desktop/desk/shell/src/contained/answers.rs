//! What a method answers when its body panicked, or must not run as its page failed. CEF's own
//! defaults are not safe here: `0` often lets through what the desk refuses (a popup, a navigation,
//! a file dialog), so a method that decides refuses, and ends the callback object it was given
//! as the desk does elsewhere (`web_refusals.rs`). The names are CEF's, and the arguments are found
//! by their place. A method that answers a value and is not here does not compile, unless it hands
//! CEF a handler: the process ends, as nothing says what CEF does without one (ADR 0429).

use std::marker::PhantomData;
use std::os::raw::c_int;
use std::sync::{Arc, Mutex};

use cef::*;

use crate::scheme::{ReplyHandler, Sending};
use crate::web_host::top;

/// The answer of a method: its place (`at`), its name, its arguments and its type.
macro_rules! contained_answer {
    // What a page may do: it may not.
    ($at:ident on_before_popup [$($arg:ident)*] $out:ty) => {
        1
    };
    ($at:ident on_before_browse [$($arg:ident)*] $out:ty) => {
        1
    };
    ($at:ident on_open_urlfrom_tab [$($arg:ident)*] $out:ty) => {
        1
    };
    ($at:ident on_drag_enter [$($arg:ident)*] $out:ty) => {
        1
    };
    ($at:ident on_before_resource_load [$($arg:ident)*] $out:ty) => {
        ::cef::ReturnValue::CANCEL
    };
    ($at:ident create [$($arg:ident)*] $out:ty) => {
        $crate::contained::answers::refused()
    };
    ($at:ident on_jsdialog
        [$b:ident $o:ident $t:ident $m:ident $p:ident $c:ident $suppress:ident] $out:ty) => {
        $crate::contained::answers::set($suppress, 1, 0)
    };
    ($at:ident on_before_unload_dialog [$b:ident $m:ident $r:ident $callback:ident] $out:ty) => {
        $crate::contained::answers::left($callback)
    };
    ($at:ident on_file_dialog
        [$b:ident $m:ident $t:ident $p:ident $f:ident $e:ident $d:ident $callback:ident]
        $out:ty) => {
        $crate::contained::answers::no_file($callback)
    };
    ($at:ident on_request_media_access_permission
        [$b:ident $f:ident $o:ident $p:ident $callback:ident] $out:ty) => {
        $crate::contained::answers::no_media($callback)
    };
    ($at:ident on_show_permission_prompt
        [$b:ident $i:ident $o:ident $p:ident $callback:ident] $out:ty) => {
        $crate::contained::answers::denied($callback)
    };
    ($at:ident run_context_menu
        [$b:ident $f:ident $p:ident $m:ident $callback:ident] $out:ty) => {
        $crate::contained::answers::no_menu($callback)
    };
    // Nothing of the menu CEF would show by itself.
    ($at:ident on_before_context_menu [$b:ident $f:ident $p:ident $model:ident]) => {
        $crate::contained::answers::emptied($model)
    };
    // A reply: it fails, and never goes out without its CSP and sandbox.
    ($at:ident open [$r:ident $handled:ident $c:ident] $out:ty) => {
        $crate::contained::answers::set($handled, 1, 0)
    };
    ($at:ident response_headers [$response:ident $length:ident $u:ident]) => {
        $crate::contained::answers::no_reply($response, $length)
    };
    ($at:ident read [$d:ident $n:ident $read:ident $c:ident] $out:ty) => {
        $crate::contained::answers::set($read, $crate::contained::answers::FAILED, 0)
    };
    ($at:ident skip [$n:ident $skipped:ident $c:ident] $out:ty) => {
        $crate::contained::answers::set($skipped, $crate::contained::answers::FAILED.into(), 0)
    };
    // A key no page took goes where it goes today: the menu bar never hears one a page could.
    ($at:ident on_key_event [$($arg:ident)*] $out:ty) => {
        ::std::os::raw::c_int::from($crate::web_host::field_menu::ends_unhandled_keys())
    };
    // The compositor sets the cursor and draws the hover titles, so CEF does neither.
    ($at:ident on_cursor_change [$($arg:ident)*] $out:ty) => {
        1
    };
    ($at:ident on_tooltip [$($arg:ident)*] $out:ty) => {
        1
    };
    // Not handled, not changed, not started, no more of them.
    ($at:ident do_close [$($arg:ident)*] $out:ty) => {
        0
    };
    ($at:ident execute [$($arg:ident)*] $out:ty) => {
        0
    };
    ($at:ident on_console_message [$($arg:ident)*] $out:ty) => {
        0
    };
    ($at:ident on_pre_key_event [$($arg:ident)*] $out:ty) => {
        0
    };
    ($at:ident on_process_message_received [$($arg:ident)*] $out:ty) => {
        0
    };
    ($at:ident screen_info [$($arg:ident)*] $out:ty) => {
        0
    };
    ($at:ident start_dragging [$($arg:ident)*] $out:ty) => {
        0
    };
    ($at:ident visit [$($arg:ident)*] $out:ty) => {
        0
    };
    // CEF wants a rectangle whatever happens.
    ($at:ident view_rect [$b:ident $rect:ident]) => {
        $crate::contained::answers::one_pixel($rect)
    };
    // Without these the desk would go on without its sandbox's switches or its schemes.
    ($at:ident on_before_command_line_processing [$($arg:ident)*]) => {
        $crate::contained::answers::ends($at)
    };
    ($at:ident on_register_custom_schemes [$($arg:ident)*]) => {
        $crate::contained::answers::ends($at)
    };
    ($at:ident on_context_initialized [$($arg:ident)*]) => {
        $crate::contained::answers::ends($at)
    };
    // It answers nothing, so there is nothing to say.
    ($at:ident $method:ident [$($arg:ident)*]) => {
        ()
    };
    // It hands CEF a handler.
    ($at:ident $method:ident [$($arg:ident)*] $out:ty) => {
        <$out as $crate::contained::answers::Handed>::ends($at)
    };
}

/// A read or a skip failed (`net::ERR_FAILED`): -1 would have CEF call an older method instead.
pub(crate) const FAILED: c_int = -2;

/// Put `value` where CEF reads it, and answer `answer`.
pub(crate) fn set<T>(out: Option<&mut T>, value: T, answer: c_int) -> c_int {
    if let Some(out) = out {
        *out = value;
    }
    answer
}

pub(crate) fn left(callback: Option<&mut JsdialogCallback>) -> c_int {
    if let Some(callback) = callback {
        callback.cont(1, None);
    }
    1
}

pub(crate) fn no_file(callback: Option<&mut FileDialogCallback>) -> c_int {
    if let Some(callback) = callback {
        callback.cancel();
    }
    1
}

pub(crate) fn no_media(callback: Option<&mut MediaAccessCallback>) -> c_int {
    if let Some(callback) = callback {
        callback.cancel();
    }
    1
}

pub(crate) fn denied(callback: Option<&mut PermissionPromptCallback>) -> c_int {
    if let Some(callback) = callback {
        let deny = sys::cef_permission_request_result_t::CEF_PERMISSION_RESULT_DENY;
        callback.cont(PermissionRequestResult::from(deny));
    }
    1
}

pub(crate) fn no_menu(callback: Option<&mut RunContextMenuCallback>) -> c_int {
    if let Some(callback) = callback {
        callback.cancel();
    }
    1
}

pub(crate) fn emptied(model: Option<&mut MenuModel>) {
    if let Some(model) = model {
        model.clear();
    }
}

pub(crate) fn no_reply(response: Option<&mut Response>, length: Option<&mut i64>) {
    if let Some(response) = response {
        response.set_error(Errorcode::FAILED);
    }
    set(length, 0, 0);
}

pub(crate) fn refused() -> Option<ResourceHandler> {
    let reply = top::refused();
    Some(ReplyHandler::new(Arc::new(Mutex::new(Sending {
        reply,
        sent: 0,
    }))))
}

pub(crate) fn one_pixel(rect: Option<&mut Rect>) {
    if let Some(rect) = rect {
        (rect.x, rect.y, rect.width, rect.height) = (0, 0, 1, 1);
    }
}

/// There is no safe answer: the process ends.
pub(crate) fn ends(at: &str) -> ! {
    super::guard::end(&format!("{at} has no answer to give instead"))
}

/// What a method hands CEF.
pub(crate) trait Handed {
    fn ends(at: &str) -> Self;
}

impl<T> Handed for Option<T> {
    fn ends(at: &str) -> Self {
        ends(at)
    }
}

/// Whether a method that answers `T` hands CEF a handler (the first of the two that fits).
pub(crate) struct Answers<T>(PhantomData<T>);

impl<T> Answers<Option<T>> {
    pub const HANDS: bool = true;
}

pub(crate) trait Value {
    const HANDS: bool = false;
}

impl<T> Value for Answers<T> {}
