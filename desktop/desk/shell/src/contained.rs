//! Every method CEF calls runs in here (#915, ADR 0429). CEF calls them across the C boundary, and
//! a panic that reaches it ends the process. `contained!` takes a whole `wrap_*!` block of the
//! binding, so no method can be left out, and puts each body in one that catches its panic. The
//! crash report is written by then (`desk_crash::install_hook`). The method then gives its answer
//! of `answers.rs`, which lets nothing through that the desk refuses. One that answers a value and
//! has none there does not compile.
//!
//! A panic costs the page whose callback it was, found by its browser (`Owner`): the browser is
//! marked as failed and closes (`web_host/failed.rs`), and until then its methods give those same
//! answers instead of running. Only the ones that clean up, and those that hand CEF a handler, go
//! on. The desk's own page and what belongs to no page go on too. `guard.rs` says when the
//! process ends after all.
//!
//! A block whose methods get no browser names the field that knows it: `contained! { wrap_task
//! [browser]: … }` (`Whose`).

use std::panic::{AssertUnwindSafe, catch_unwind};

use cef::{Browser, Frame, ImplBrowser, ImplFrame};

use crate::web_host::view::a11y::Exports;

#[macro_use]
pub(crate) mod answers;

/// A `wrap_*!` block of the binding whose methods are contained.
macro_rules! contained {
    ($wrap:ident : $($rest:tt)*) => { contained! { $wrap [] : $($rest)* } };
    ($wrap:ident $of:tt : $vis:vis struct $name:ident; $($rest:tt)*) => {
        contained! { $wrap $of : $vis struct $name {} $($rest)* }
    };
    ($wrap:ident $of:tt : $vis:vis struct $name:ident { $($fields:tt)* } impl $base:ident {
        $($(#[$attr:meta])* fn $method:ident(
            &$self:ident $(, $arg:ident : $ty:ty)* $(,)?
        ) $(-> $out:ty)? { $($body:tt)* })*
    }) => {
        $wrap! {
            $vis struct $name { $($fields)* }

            impl $base {
                $($(#[$attr])* fn $method(&$self $(, $arg : $ty)*) $(-> $out)? {
                    #[allow(unused_imports)]
                    use $crate::contained::{Lend as _, NoBrowser as _};
                    const AT: &str = concat!(
                        module_path!(), "::", stringify!($name), "::", stringify!($method)
                    );
                    $(let mut $arg = $arg;)*
                    contained_method!(
                        AT $method $self $of [$($arg)*] [$($out)?] { $($body)* }
                    )
                })*
            }
        }
    };
}

/// One method of a contained block. Once a browser has closed, it has not failed any more.
macro_rules! contained_method {
    ($at:ident on_before_close $self:ident $of:tt $args:tt $out:tt $body:tt) => {{
        contained_body!($at on_before_close $self $of $args $out $body);
        $crate::contained::closed(|| contained_owner!($of $self $args));
    }};
    ($at:ident $method:ident $self:ident $of:tt $args:tt $out:tt $body:tt) => {
        contained_body!($at $method $self $of $args $out $body)
    };
}

/// A method's body, which is lent its arguments: they are there for its answer after a panic.
macro_rules! contained_body {
    ($at:ident $method:ident $self:ident $of:tt [$($arg:ident)*] [$($out:ty)?] {
        $($body:tt)*
    }) => {
        match $crate::contained::run(
            $crate::contained::enter($at, contained_always!($method $($out)?), || {
                contained_owner!($of $self [$($arg)*])
            }),
            || $(-> $out)? {
                $(let $arg = $crate::contained::Lent(&mut $arg).lend();)*
                $($body)*
            },
        ) {
            Ok(answer) => answer,
            Err(why) => {
                $crate::contained::stopped($at, why, || contained_owner!($of $self [$($arg)*]));
                contained_answer!($at $method [$($arg)*] $($out)?)
            }
        }
    };
}

/// Whose a call is: the browser among its arguments, or what the field its block names knows.
macro_rules! contained_owner {
    ([$($of:ident)?] $self:ident [$($arg:ident)*]) => {{
        let owner = $crate::contained::Owner::default();
        $(let owner = owner.of(&$self.$of);)?
        $(let owner = owner.shown_by($crate::contained::Lent(&mut $arg).browser());)*
        owner
    }};
}

/// Whether a method's body runs whatever failed: it cleans up, makes its browser known to the
/// host that closes it, or hands CEF a handler (whose own methods are contained).
macro_rules! contained_always {
    (do_close $out:ty) => {
        true
    };
    (on_after_created) => {
        true
    };
    (on_before_close) => {
        true
    };
    // A scheme's reply to a failed page is a refusal.
    (create $out:ty) => {
        false
    };
    ($method:ident) => {
        false
    };
    ($method:ident $out:ty) => {{
        #[allow(unused_imports)]
        use $crate::contained::answers::Value as _;
        $crate::contained::answers::Answers::<$out>::HANDS
    }};
}

pub(crate) mod fault;
mod guard;

#[cfg(test)]
pub(crate) use guard::{Job, tests_guard};
pub(crate) use guard::{begin, hosted};

/// The page a call is about: the browser that shows it, and its surface where a block names it.
#[derive(Clone, Default)]
pub(crate) struct Owner {
    pub browser: Option<Browser>,
    pub surface: Option<String>,
}

impl Owner {
    pub fn of(mut self, whose: &impl Whose) -> Owner {
        whose.tell(&mut self);
        self
    }

    pub fn shown_by(mut self, browser: Option<Browser>) -> Owner {
        self.browser = browser.or(self.browser);
        self
    }

    /// Its browser's identifier.
    pub fn id(&self) -> Option<i32> {
        self.browser.as_ref().map(Browser::identifier)
    }
}

/// A field that knows whose its block's calls are.
pub(crate) trait Whose {
    fn tell(&self, owner: &mut Owner);
}

impl Whose for Browser {
    fn tell(&self, owner: &mut Owner) {
        owner.browser = Some(self.clone());
    }
}

/// What a task does in a frame is its own page's, whoever asked for it.
impl Whose for Frame {
    fn tell(&self, owner: &mut Owner) {
        owner.browser = self.browser();
    }
}

/// Chromium says its tree for the browser that exports it.
impl Whose for Exports {
    fn tell(&self, owner: &mut Owner) {
        owner.browser = self.lock().browser.clone();
    }
}

/// The surface a browser is made for, which its host may not know it by yet.
impl Whose for String {
    fn tell(&self, owner: &mut Owner) {
        owner.surface = Some(self.clone());
    }
}

/// An argument of a method, lent to its body.
pub(crate) struct Lent<'a, T>(pub &'a mut T);

impl<'a, T> Lent<'a, Option<&mut T>> {
    pub fn lend(self) -> Option<&'a mut T> {
        self.0.as_deref_mut()
    }
}

impl Lent<'_, Option<&mut Browser>> {
    pub fn browser(self) -> Option<Browser> {
        self.0.as_deref().cloned()
    }
}

/// Every argument that is no `Option<&mut T>` can be cloned. (`Lent`'s own methods go first.)
pub(crate) trait Lend<T> {
    fn lend(self) -> T;
}

impl<T: Clone> Lend<T> for Lent<'_, T> {
    fn lend(self) -> T {
        self.0.clone()
    }
}

/// An argument that is no browser.
pub(crate) trait NoBrowser: Sized {
    fn browser(self) -> Option<Browser> {
        None
    }
}

impl<T> NoBrowser for Lent<'_, T> {}

/// What a method does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Entry {
    Run,
    /// Its page failed.
    Skip,
    /// It panics on purpose (`fault.rs`).
    Panic,
}

/// Why a method's body gave no answer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Stopped {
    Skipped,
    Panicked,
}

/// What the method `at` does. `owner` is asked only when a page failed or a fault is set, so
/// that a call costs the desk nothing else.
pub(crate) fn enter(at: &str, always: bool, owner: impl FnOnce() -> Owner) -> Entry {
    let Some(guard) = guard::now() else {
        return Entry::Run;
    };
    if !guard.any_failed() && !guard.faults.any() {
        return Entry::Run;
    }
    let browser = owner().id();
    if guard.faults.due(at, browser) {
        Entry::Panic
    } else if !always && browser.is_some_and(|id| guard.has_failed(id)) {
        Entry::Skip
    } else {
        Entry::Run
    }
}

/// Run `body`, if `entry` says so.
pub(crate) fn run<T>(entry: Entry, body: impl FnOnce() -> T) -> Result<T, Stopped> {
    if entry == Entry::Skip {
        return Err(Stopped::Skipped);
    }
    // What a panic left half-changed is the page's, which closes.
    catch_unwind(AssertUnwindSafe(|| {
        if entry == Entry::Panic {
            fault::panic();
        }
        body()
    }))
    .map_err(|payload| {
        // Its own drop could panic.
        std::mem::forget(payload);
        Stopped::Panicked
    })
}

/// The body of `at` gave no answer. After a panic, its page fails, or the process ends.
pub(crate) fn stopped(at: &'static str, why: Stopped, owner: impl FnOnce() -> Owner) {
    if why == Stopped::Panicked {
        guard::panicked(at, owner);
    }
}

/// The next `method` (`Block::method`) of browser `id` panics: a check in a development build.
pub(crate) fn panic_next(method: &str, id: i32) {
    if let Some(guard) = guard::now() {
        guard.faults.set(method, Some(id));
    }
}

/// The browser of `owner` has closed.
pub(crate) fn closed(owner: impl FnOnce() -> Owner) {
    if let Some(guard) = guard::now()
        && guard.any_failed()
        && let Some(id) = owner().id()
    {
        guard.forget(id);
    }
}

#[cfg(test)]
pub(crate) mod fakes;
#[cfg(test)]
mod tests;
