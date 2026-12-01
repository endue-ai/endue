//! What the host does about a page whose callback panicked (#915, `contained.rs`, ADR 0429). The
//! failure is the browser's and not its surface's name's, which another browser may have by now.
//! Its browser closes, and what comes after it is what comes after the page is lost otherwise: an
//! app's surface is as one whose renderer died, whose next wake opens a new browser; a window's
//! page opens anew (ADR 0201); an app in an OS window opens there again (ADR 0205); a web view
//! ends, and its app hears it (ADR 0216). The desk's own page, the palette and the banner are
//! none of the host's surfaces: they go on.
//!
//! The method that cleans up after a browser may be the one that panicked. So what it does is
//! done here again for a browser that is gone, and each of these may be done twice.

use std::sync::{Arc, Mutex, TryLockError, Weak};

use cef::*;
use desk_boot::report::Channel;
use desk_surface::generated::{SurfaceDeathReason, SurfaceDied, SurfaceDiedType, SurfaceMessage};

use super::lifecycle::{self, Action, State};
use super::relay::WeakRelay;
use super::window_pages::{close_replaced, forget, is_window_page};
use super::{Inner, SurfaceSink, WebHost, drag, frames, web_rules};
use crate::host::Desk;

/// A host that its own callbacks' guard does not keep.
pub(crate) struct WeakHost {
    inner: Weak<Mutex<Inner>>,
    sink: Weak<dyn SurfaceSink>,
    relay: WeakRelay,
    desk: Option<Weak<Desk>>,
    shared_textures: bool,
}

impl WeakHost {
    pub fn upgrade(&self) -> Option<WebHost> {
        Some(WebHost {
            inner: self.inner.upgrade()?,
            sink: self.sink.upgrade()?,
            relay: self.relay.upgrade()?,
            desk: match &self.desk {
                Some(desk) => Some(desk.upgrade()?),
                None => None,
            },
            shared_textures: self.shared_textures,
        })
    }
}

/// What a browser shows, by the surface it is or by its window's surface host.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Page {
    /// An app's surface.
    Surface(String),
    /// A window's own page.
    Window(String),
    /// The web view of the window with this surface host.
    Web(String),
    /// An app's surface in an OS window of its own.
    Out(String),
    /// A browser just made for this surface, which the host does not have yet.
    Made(String),
}

/// What browser `id` shows, if it is one of the host's.
fn shown(inner: &Inner, id: i32) -> Option<Page> {
    let its = |browser: &Option<Browser>| browser.as_ref().is_some_and(|b| b.identifier() == id);
    let record = (inner.records.iter()).find(|(_, record)| its(&record.browser));
    if let Some((surface, _)) = record {
        return Some(match web_rules::host_of(surface) {
            Some(host) => Page::Web(host.to_owned()),
            None if is_window_page(surface) => Page::Window(surface.clone()),
            None => Page::Surface(surface.clone()),
        });
    }
    inner.apps.shown_by(&its).map(Page::Out)
}

impl WebHost {
    pub(crate) fn downgrade(&self) -> WeakHost {
        WeakHost {
            inner: Arc::downgrade(&self.inner),
            sink: Arc::downgrade(&self.sink),
            relay: self.relay.downgrade(),
            desk: self.desk.as_ref().map(Arc::downgrade),
            shared_textures: self.shared_textures,
        }
    }

    /// Whether browser `id` is one of the host's. Not while the host does something else: a
    /// callback that panicked must not wait for it.
    pub(crate) fn shows(&self, id: i32) -> bool {
        let inner = match self.inner.try_lock() {
            Ok(inner) => inner,
            Err(TryLockError::Poisoned(poisoned)) => poisoned.into_inner(),
            Err(TryLockError::WouldBlock) => return false,
        };
        shown(&inner, id).is_some()
    }

    /// What browser `id` shows. The host may not have the browser of `made_for` yet.
    pub(crate) fn page_of(&self, id: i32, made_for: Option<String>) -> Option<Page> {
        shown(&self.inner(), id).or_else(|| made_for.map(Page::Made))
    }

    /// A callback of `browser`, which shows `page`, panicked: it closes.
    pub(crate) fn fail(&self, page: Page, browser: &Browser) {
        let (id, open) = (browser.identifier(), browser.is_valid() == 1);
        let said = format!("a callback of {page:?} panicked; its browser closes (ADR 0429)");
        let said = Channel::WebHost.error(said);
        said.about("page", &format!("{page:?}")).say();
        match page {
            Page::Surface(surface) if open => self.fail_surface(&surface, browser),
            Page::Surface(surface) => self.closed(&surface, id),
            Page::Window(surface) if open => {
                let gone = forget(&mut self.inner(), &surface, id);
                if let Some(browser) = gone {
                    close_replaced(&surface, &browser, "failed");
                }
            }
            Page::Window(surface) => self.window_page_closed(&surface, id),
            // Its view ends with it, and the app of its window hears that.
            Page::Web(host) => self.web_end(&host),
            Page::Out(surface) if open => self.app_again(&surface),
            Page::Out(surface) => self.app_closed(&surface, id),
            Page::Made(surface) => {
                if let Some(host) = browser.host().filter(|_| open) {
                    host.close_browser(1);
                }
                let waits =
                    (self.inner().records.get(&surface)).is_some_and(|r| r.browser.is_none());
                if let Some(host) = web_rules::host_of(&surface).filter(|_| waits) {
                    self.web_end(host);
                }
            }
        }
    }

    /// The page of app surface `surface` failed in `browser`, which closes. What is kept for the
    /// surface's next page starts anew, as a panic may have left it half-changed; the numbers of
    /// its frames go on, for the compositor.
    fn fail_surface(&self, surface: &str, browser: &Browser) {
        let (view, pace, died) = {
            let mut inner = self.inner();
            let Some(record) = inner.records.get_mut(surface) else {
                return;
            };
            let was = record.state;
            let (next, actions) = was.failed();
            if !actions.contains(&Action::Close) {
                return;
            }
            record.state = next;
            record.pacing = frames::Pacing::new(record.pacing.pace());
            record.drag = drag::DragIds::default();
            record.composing = None;
            record.view.lock().renew();
            let died = matches!(was, State::Live { .. });
            (record.view.clone(), record.pacing.pace(), died)
        };
        self.act(surface, Action::Close, &view, Some(browser), pace);
        if died {
            self.say_died(surface, SurfaceDeathReason::Crashed, None);
        }
    }

    /// The renderer of browser `browser` of `surface` ended without being asked.
    pub fn died(&self, surface: &str, browser: i32, status: TerminationStatus, code: i32) {
        let died = {
            let mut inner = self.inner();
            let Some(record) = inner.records.get_mut(surface) else {
                return;
            };
            let current = record
                .browser
                .as_ref()
                .is_some_and(|b| b.identifier() == browser);
            let was = record.state;
            record.state = was.died();
            current && record.state != was
        };
        if died {
            let reason = lifecycle::death_reason(status);
            self.say_died(surface, reason, Some(i64::from(code)));
        }
    }

    /// The next `method` (`Block::method`) of `surface`'s browser panics: a check in a
    /// development build (`compositor_panic`).
    pub(crate) fn panic_next(&self, surface: &str, method: &str) -> Result<(), String> {
        let browser = self.browser(surface);
        let browser = browser.ok_or_else(|| format!("{surface} has no browser"))?;
        crate::contained::panic_next(method, browser.identifier());
        Ok(())
    }

    fn say_died(&self, surface: &str, reason: SurfaceDeathReason, exit_code: Option<i64>) {
        self.sink.message(SurfaceMessage::SurfaceDied(SurfaceDied {
            r#type: SurfaceDiedType::Died,
            surface: surface.to_owned(),
            reason,
            exit_code,
        }));
    }
}

#[cfg(test)]
#[path = "failed_tests.rs"]
pub(super) mod tests;
