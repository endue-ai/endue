//! The accessibility tree over AT-SPI, as the `Computer` calls want it: the shared walker over the
//! live bus, an element named again by its pid and child-index path, actions, settings and the
//! focus. Every call blocks on the driver's D-Bus runtime.

use std::future::Future;
use std::sync::Mutex;

use zbus::Connection;

use super::a11y_act as act;
use super::atspi::{self, COMPONENT, Obj};
use super::bus::{self, CALL_TIMEOUT};
use super::numbers::position;
use super::roles::{self, State};
use crate::ax::{
    self as tree, AxAction, Budget, Element, ElementRef, MAX_NODES, Query, Setting, Source, Tree,
};
use crate::{Error, ErrorCode, not_found};

/// How long one step that sends several messages may take.
const STEP: std::time::Duration = std::time::Duration::from_secs(6);

/// The session bus, and the accessibility bus once reached.
pub(crate) struct A11y {
    session: Connection,
    bus: Mutex<Option<Connection>>,
}

/// Run `work` with the accessibility bus.
fn block<T, F, Fut>(bus: &Connection, what: &str, work: F) -> Result<T, Error>
where
    T: Send + 'static,
    F: FnOnce(Connection) -> Fut,
    Fut: Future<Output = Result<T, Error>> + Send + 'static,
{
    bus::run(STEP, what, work(bus.clone()))
}

impl A11y {
    pub(crate) fn new(session: Connection) -> Self {
        Self {
            session,
            bus: Mutex::new(None),
        }
    }

    /// The accessibility bus, reached on first use.
    pub(crate) fn bus(&self) -> Result<Connection, Error> {
        let mut bus = self.bus.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(connection) = bus.as_ref() {
            return Ok(connection.clone());
        }
        let session = self.session.clone();
        let connection = bus::run(STEP, "reaching the accessibility bus", async move {
            atspi::open(&session).await
        })?;
        *bus = Some(connection.clone());
        Ok(connection)
    }

    /// Whether the bus is reachable and toolkits are asked to expose their trees.
    pub(crate) fn status(&self) -> (bool, bool) {
        let session = self.session.clone();
        let enabled = bus::run(CALL_TIMEOUT, "reading org.a11y.Status", async move {
            atspi::enabled(&session)
                .await
                .map_err(|e| bus::failed("org.a11y.Status", &e))
        });
        (self.bus().is_ok(), enabled.unwrap_or(false))
    }

    /// Ask toolkits to expose their trees.
    pub(crate) fn enable(&self) -> Result<(), Error> {
        let session = self.session.clone();
        bus::run(
            CALL_TIMEOUT,
            "turning on assistive technologies",
            async move {
                atspi::enable(&session)
                    .await
                    .map_err(|e| bus::failed("turning on assistive technologies", &e))
            },
        )
    }

    /// The applications on the bus with their pids and names, and which has an active window.
    pub(crate) fn apps(&self) -> Result<Vec<(i32, String, bool)>, Error> {
        block(&self.bus()?, "listing the apps", |a11y| async move {
            let mut apps = Vec::new();
            for (app, pid) in atspi::apps(&a11y).await {
                let name = atspi::name(&a11y, &app).await.unwrap_or_default();
                let mut active = false;
                for window in atspi::children(&a11y, &app).await {
                    active |= atspi::states(&a11y, &window).await.has(State::Active);
                }
                apps.push((pid, name, active));
            }
            Ok(apps)
        })
    }

    /// Every app's top-level windows: pid, app name, the window as an element with its path.
    pub(crate) fn windows(&self) -> Result<Vec<(i32, String, Element)>, Error> {
        block(&self.bus()?, "listing the windows", |a11y| async move {
            Ok(atspi::windows(&a11y).await)
        })
    }

    /// One element's attributes, with its path.
    pub(crate) fn element(&self, target: &ElementRef) -> Result<Element, Error> {
        let bus = self.bus()?;
        let obj = resolve(&bus, target)?;
        let path = target.path.clone();
        block(&bus, "reading the element", move |a11y| async move {
            let mut element = atspi::read(&a11y, &obj).await;
            element.path = path;
            Ok(element)
        })
    }

    pub(crate) fn tree(&self, root: &ElementRef, budget: Budget) -> Result<Tree, Error> {
        let bus = self.bus()?;
        let obj = resolve(&bus, root)?;
        let mut live = Live { bus };
        Ok(tree::tree(
            &mut live,
            root.pid,
            obj,
            root.path.clone(),
            budget,
        ))
    }

    pub(crate) fn find(
        &self,
        root: &ElementRef,
        query: &Query,
        budget: Budget,
    ) -> Result<Vec<Element>, Error> {
        let bus = self.bus()?;
        let obj = resolve(&bus, root)?;
        let mut live = Live { bus };
        Ok(tree::find(&mut live, obj, root.path.clone(), query, budget))
    }

    pub(crate) fn perform(&self, target: &ElementRef, action: AxAction) -> Result<Element, Error> {
        let bus = self.bus()?;
        let obj = resolve(&bus, target)?;
        let what = format!("{} on {}", action.name(), target.describe());
        let path = target.path.clone();
        block(&bus, &what.clone(), move |a11y| async move {
            let mut before = atspi::read(&a11y, &obj).await;
            before.path = path;
            act::perform(&a11y, &obj, action, &what).await?;
            Ok(before)
        })
    }

    pub(crate) fn set(&self, target: &ElementRef, setting: &Setting) -> Result<Element, Error> {
        let bus = self.bus()?;
        let obj = resolve(&bus, target)?;
        let what = format!("setting {} of {}", setting.attribute(), target.describe());
        let (path, setting) = (target.path.clone(), setting.clone());
        block(&bus, &what.clone(), move |a11y| async move {
            act::set(&a11y, &obj, &setting, &what).await?;
            let mut after = atspi::read(&a11y, &obj).await;
            after.path = path;
            Ok(after)
        })
    }

    /// The active app's pid, its active window and the focused element, each with its path.
    /// A toolkit that marks no window active (GTK 4 on X11) is read through `front`, the pid the
    /// window manager says is active, and its first window.
    pub(crate) fn focused(
        &self,
        front: Option<i32>,
    ) -> Result<(i32, Option<Element>, Option<Element>), Error> {
        block(&self.bus()?, "reading the focus", move |a11y| async move {
            let apps = atspi::apps(&a11y).await;
            for pass in [false, true] {
                for (app, pid) in &apps {
                    if pass && Some(*pid) != front {
                        continue;
                    }
                    let windows = atspi::children(&a11y, app).await;
                    for (index, window) in windows.into_iter().enumerate() {
                        let active = atspi::states(&a11y, &window).await.has(State::Active);
                        if !active && !pass {
                            continue;
                        }
                        let mut element = atspi::read(&a11y, &window).await;
                        element.path = vec![position(index)];
                        let focus = focus_below(&a11y, window, vec![position(index)]).await;
                        return Ok((*pid, Some(element), focus));
                    }
                }
            }
            Err(not_found(
                "no app with an accessibility tree has an active window; the frontmost app may \
                 expose no tree",
            ))
        })
    }

    /// Bring the app of `pid` forward by focusing its first window.
    pub(crate) fn raise(&self, pid: i32) -> Result<(), Error> {
        block(
            &self.bus()?,
            "bringing the app forward",
            move |a11y| async move {
                let app = atspi::app(&a11y, pid).await?;
                for window in atspi::children(&a11y, &app).await {
                    let ok: bool = atspi::call(&a11y, &window, COMPONENT, "GrabFocus", &())
                        .await
                        .unwrap_or(false);
                    if ok {
                        return Ok(());
                    }
                }
                Err(Error::new(
                    ErrorCode::Unsupported,
                    format!(
                        "the compositor did not let the app of pid {pid} come forward; Wayland \
                     leaves that to the person: click its window or pick it in the overview"
                    ),
                ))
            },
        )
    }
}

/// The element `target` names, checked against the role it expects.
fn resolve(bus: &Connection, target: &ElementRef) -> Result<Obj, Error> {
    let target = target.clone();
    block(bus, "finding the element", move |a11y| async move {
        let gone = || {
            not_found(format!(
                "there is no {}; read the tree again",
                target.describe()
            ))
        };
        let mut obj = atspi::app(&a11y, target.pid).await?;
        for &index in &target.path {
            obj = atspi::child(&a11y, &obj, index).await.ok_or_else(gone)?;
        }
        if target.role.is_some() {
            let name = atspi::role_name(&a11y, &obj).await.map_err(|_| gone())?;
            let multi = atspi::states(&a11y, &obj).await.has(State::MultiLine);
            target.check_role(&roles::ax_role(&name, multi))?;
        }
        Ok(obj)
    })
}

/// The focused element below `root`, looking only into what is showing, depth first.
async fn focus_below(a11y: &Connection, root: Obj, path: Vec<u32>) -> Option<Element> {
    let mut stack = vec![(root, path)];
    let mut visited = 0;
    while let Some((obj, path)) = stack.pop() {
        visited += 1;
        if visited > MAX_NODES {
            return None;
        }
        let states = atspi::states(a11y, &obj).await;
        if states.has(State::Focused) {
            let mut element = atspi::read(a11y, &obj).await;
            element.path = path;
            return Some(element);
        }
        let children = atspi::children(a11y, &obj).await;
        for (index, child) in children.into_iter().enumerate().rev() {
            let mut below = path.clone();
            below.push(position(index));
            if atspi::states(a11y, &child).await.has(State::Showing) {
                stack.push((child, below));
            }
        }
    }
    None
}

/// The live bus as a walk source.
struct Live {
    bus: Connection,
}

impl Live {
    fn ask<T, Fut>(&self, work: impl FnOnce(Connection) -> Fut) -> Option<T>
    where
        T: Send + 'static,
        Fut: Future<Output = T> + Send + 'static,
    {
        let future = work(self.bus.clone());
        bus::run(STEP, "reading the tree", async move { Ok(future.await) }).ok()
    }
}

impl Source for Live {
    type Handle = Obj;

    fn children(&mut self, of: &Obj) -> Vec<Obj> {
        let of = of.clone();
        self.ask(|a11y| async move { atspi::children(&a11y, &of).await })
            .unwrap_or_default()
    }

    fn child_count(&mut self, of: &Obj) -> u32 {
        let of = of.clone();
        self.ask(|a11y| async move { atspi::child_count(&a11y, &of).await })
            .unwrap_or(0)
    }

    fn element(&mut self, of: &Obj) -> Element {
        let of = of.clone();
        self.ask(|a11y| async move { atspi::read(&a11y, &of).await })
            .unwrap_or_else(|| Element::new("AXUnknown"))
    }
}
