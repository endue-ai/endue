//! Web views for the core (#273, ADR 0216): `web.*` asks the web host on the event loop's thread,
//! where CEF's browsers live, and waits for its answer; and what the compositor window does for
//! the views each look: it lays each view's page out at its box, shows the ones whose app
//! surface is drawn live and hides the rest, and lets go of the pictures of views that ended.
//! The keys stand in: where the desk gives them to an app surface whose view has them (a press
//! in the view, `web.focus`), they go to the view (`WebHost::web_stand_in`). Reading a view's
//! page and acting in it is `web_control.rs`.

use std::collections::BTreeSet;
use std::sync::mpsc;
use std::time::Duration;

use desk_bridge::{WebActResult, WebAction, WebReadResult, WebStep};
use desk_compositor::input::Out;
use desk_core::{WebCookie, WebError, WebHistoryTarget, WebNamed, WebPlace, WebViews};
use desk_surface::generated::CompositorMessage;

use super::CompositorWindow;
use crate::pump::Pump;
use crate::web_host::web_rules;

/// How long a call waits for the event loop.
const WAIT: Duration = Duration::from_secs(10);
/// How long a cookie may take to be in the jar once CEF has it: the Browser waits on it.
const PLANT: Duration = Duration::from_secs(2);

/// What the core shows web views through while the compositor window is open.
pub struct Web {
    pub(super) pump: Pump,
}

impl Web {
    pub fn new(pump: Pump) -> Web {
        Web { pump }
    }

    /// Run `job` with the compositor window on the event loop and wait for what it answers.
    pub(super) fn ask<T: Send + 'static>(
        &self,
        job: impl FnOnce(&mut CompositorWindow) -> Result<T, WebError> + Send + 'static,
    ) -> Result<T, WebError> {
        let (sent, answered) = mpsc::channel();
        self.pump.run(move |shell, _| {
            let answer = match shell.compositor.as_mut() {
                Some(compositor) => {
                    let answer = job(compositor);
                    // The next frame lays the views out again.
                    compositor.shared.lock().dirty = true;
                    answer
                }
                None => Err(WebError::Failed("the desk has no compositor window".into())),
            };
            let _ = sent.send(answer);
        });
        answered
            .recv_timeout(WAIT)
            .map_err(|_| WebError::Failed("the compositor did not answer".into()))?
    }
}

impl WebViews for Web {
    fn open(&self, surface: &str, view: &str, url: Option<&str>) -> Result<(), WebError> {
        let (surface, view, url) = (surface.to_owned(), view.to_owned(), url.map(str::to_owned));
        self.ask(move |c| c.host.web_open(&surface, &view, url.as_deref()))
    }

    fn place(&self, view: &str, place: WebPlace) -> Result<(), WebError> {
        let view = view.to_owned();
        self.ask(move |c| c.host.web_place(&view, place))
    }

    fn load(&self, view: &str, url: &str) -> Result<(), WebError> {
        let (view, url) = (view.to_owned(), url.to_owned());
        self.ask(move |c| c.host.web_load(&view, &url))
    }

    fn go(&self, view: &str, step: WebStep) -> Result<(), WebError> {
        let view = view.to_owned();
        self.ask(move |c| c.host.web_go(&view, step))
    }

    fn history_target(
        &self,
        view: &str,
        at: &str,
        step: WebStep,
    ) -> Result<Option<WebHistoryTarget>, WebError> {
        self.inspect_history(view, at, step)
    }

    fn go_history(
        &self,
        view: &str,
        at: &str,
        step: WebStep,
        expected: &WebHistoryTarget,
    ) -> Result<(), WebError> {
        self.go_history_entry(view, at, step, expected)
    }

    fn focus(&self, view: &str) -> Result<(), WebError> {
        let view = view.to_owned();
        self.ask(move |c| c.host.web_focus(&view))
    }

    fn read(&self, view: &str, at: &str, from: u64, max: u64) -> Result<WebReadResult, WebError> {
        self.read_page(view, at, from, max)
    }

    fn named(
        &self,
        view: &str,
        at: &str,
        r#ref: Option<&str>,
    ) -> Result<Option<WebNamed>, WebError> {
        self.name_in(view, at, r#ref).map(Some)
    }

    fn act(&self, view: &str, at: &str, action: &WebAction) -> Result<WebActResult, WebError> {
        self.act_in(view, at, action)
    }

    fn set_cookie(&self, cookie: &WebCookie) -> Result<(), WebError> {
        let (planted, took) = mpsc::channel();
        let cookie = cookie.clone();
        self.ask(move |c| c.host.web_set_cookie(&cookie, planted))?;
        match took.recv_timeout(PLANT) {
            Ok(true) => Ok(()),
            Ok(false) => Err(WebError::Failed("CEF did not take the cookie".into())),
            Err(_) => Err(WebError::Failed("the cookie jar did not answer".into())),
        }
    }

    // Nobody waits for a close: the core forgot the view before it asked.
    fn close(&self, view: &str) {
        let view = view.to_owned();
        self.pump.run(move |shell, _| {
            if let Some(compositor) = shell.compositor.as_mut() {
                compositor.host.web_close(&view);
                compositor.web_swept();
            }
        });
    }
}

impl CompositorWindow {
    /// The pictures of web views that ended go, and the router forgets them: a view opened again
    /// in the same window never shows the last one's page.
    pub(super) fn web_swept(&mut self) {
        let open: BTreeSet<String> = self.host.web_surfaces().into_iter().collect();
        // A view's open popup (a list, a picker) is kept under its own name and goes with it.
        let popup = crate::web_host::render::popup::id("");
        let gone: Vec<String> = (self.shared.lock().surfaces())
            .filter(|s| web_rules::is_web_view(s) && !s.ends_with(&popup) && !open.contains(*s))
            .map(str::to_owned)
            .collect();
        if gone.is_empty() {
            return;
        }
        let mut composed = self.shared.lock();
        for surface in &gone {
            composed.destroy(surface);
        }
        composed.dirty = true;
        drop(composed);
        for surface in &gone {
            self.forget(surface);
        }
    }

    /// After a look that drew the app surfaces in `live` (by host): each view's page is laid
    /// out at its box and shown while its app's surface is drawn, hidden while it is not.
    pub(super) fn web_laid_out(&mut self, live: &BTreeSet<String>) {
        let scale = self.window.scale_factor() as f32;
        self.host.web_laid_out(&|host| live.contains(host), scale);
        self.web_swept();
    }

    /// A press the router sent on: in a view it gives the view the keys, on its window's app
    /// surface it takes them back.
    pub(super) fn web_pressed(&self, outs: &[Out]) {
        for out in outs {
            if let Out::Send(CompositorMessage::SurfacePointerDown(down)) = out {
                self.host.web_pressed(&down.surface);
            }
        }
    }
}
