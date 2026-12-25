//! The accessibility bus (AT-SPI 2): a bus of its own, whose address the session bus's
//! `org.a11y.Bus` gives. The registry's root lists the applications; each element is a bus name
//! and an object path, and answers `org.a11y.atspi.Accessible` and the other interfaces it has.
//! Elements read into the crate's `Element`, roles and actions in AX words (`roles`).

use zbus::{Connection, OwnedObjectPath, OwnedVariant};

use super::bus::{self, CALL_TIMEOUT};
use super::roles::{self, State, States};
use crate::ax::{Element, MAX_TEXT, clip};
use crate::{Error, ErrorCode, Rect};

pub(crate) const ACCESSIBLE: &str = "org.a11y.atspi.Accessible";
pub(crate) const ACTION: &str = "org.a11y.atspi.Action";
pub(crate) const COMPONENT: &str = "org.a11y.atspi.Component";
pub(crate) const TEXT: &str = "org.a11y.atspi.Text";
pub(crate) const EDITABLE_TEXT: &str = "org.a11y.atspi.EditableText";
pub(crate) const VALUE: &str = "org.a11y.atspi.Value";
const REGISTRY: &str = "org.a11y.atspi.Registry";
const ROOT: &str = "/org/a11y/atspi/accessible/root";
/// `ATSPI_COORD_TYPE_SCREEN`.
const SCREEN: u32 = 0;

/// One element: the bus name of its app and its object path.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct Obj {
    pub name: String,
    pub path: OwnedObjectPath,
}

impl Obj {
    fn from_pair((name, path): (String, OwnedObjectPath)) -> Self {
        Self { name, path }
    }

    /// The null reference AT-SPI answers for "none".
    fn is_null(&self) -> bool {
        self.name.is_empty() || self.path.as_str() == "/org/a11y/atspi/null"
    }
}

/// What every call answers when the accessibility bus cannot be reached.
pub(crate) fn no_bus(detail: &str) -> Error {
    Error::new(
        ErrorCode::Unsupported,
        format!(
            "the accessibility bus (AT-SPI) cannot be reached ({detail}); install at-spi2-core \
             and turn on assistive technologies in the desktop's accessibility settings"
        ),
    )
}

/// The accessibility bus's address, from the session bus.
pub(crate) async fn address(session: &Connection) -> zbus::Result<String> {
    session
        .call_method(
            Some("org.a11y.Bus"),
            "/org/a11y/bus",
            Some("org.a11y.Bus"),
            "GetAddress",
            &(),
        )
        .await?
        .body()
        .deserialize::<String>()
}

/// Whether toolkits are asked to expose their trees (`org.a11y.Status.IsEnabled`).
pub(crate) async fn enabled(session: &Connection) -> zbus::Result<bool> {
    let reply = session
        .call_method(
            Some("org.a11y.Bus"),
            "/org/a11y/bus",
            Some("org.freedesktop.DBus.Properties"),
            "Get",
            &("org.a11y.Status", "IsEnabled"),
        )
        .await?;
    bool::try_from(reply.body().deserialize::<OwnedVariant>()?)
}

/// Ask toolkits to expose their trees; apps started before may need a restart to.
pub(crate) async fn enable(session: &Connection) -> zbus::Result<()> {
    session
        .call_method(
            Some("org.a11y.Bus"),
            "/org/a11y/bus",
            Some("org.freedesktop.DBus.Properties"),
            "Set",
            &("org.a11y.Status", "IsEnabled", zbus::Variant::from(true)),
        )
        .await?;
    Ok(())
}

/// The accessibility bus.
pub(crate) async fn open(session: &Connection) -> Result<Connection, Error> {
    let address = address(session).await.map_err(|e| no_bus(&e.to_string()))?;
    bus::connect(&address, CALL_TIMEOUT)
        .await
        .map_err(|e| no_bus(&e.to_string()))
}

pub(crate) async fn call<B, R>(
    a11y: &Connection,
    obj: &Obj,
    interface: &str,
    method: &str,
    body: &B,
) -> zbus::Result<R>
where
    B: serde::Serialize + zbus::DynamicType,
    R: for<'d> zbus::wire::DynamicDeserialize<'d>,
{
    a11y.call_method(
        Some(obj.name.as_str()),
        obj.path.as_str(),
        Some(interface),
        method,
        body,
    )
    .await?
    .body()
    .deserialize::<R>()
}

pub(crate) async fn property<R>(
    a11y: &Connection,
    obj: &Obj,
    interface: &str,
    name: &str,
) -> zbus::Result<R>
where
    R: TryFrom<OwnedVariant, Error = zbus::Error>,
{
    let value: OwnedVariant = call(
        a11y,
        obj,
        "org.freedesktop.DBus.Properties",
        "Get",
        &(interface, name),
    )
    .await?;
    R::try_from(value)
}

/// The applications on the bus, with their pids.
pub(crate) async fn apps(a11y: &Connection) -> Vec<(Obj, i32)> {
    let mut apps = Vec::new();
    let Ok(path) = OwnedObjectPath::try_from(ROOT) else {
        return apps;
    };
    let root = Obj {
        name: REGISTRY.to_owned(),
        path,
    };
    for app in children(a11y, &root).await {
        if let Some(pid) = pid(a11y, &app.name).await {
            apps.push((app, pid));
        }
    }
    apps
}

async fn pid(a11y: &Connection, name: &str) -> Option<i32> {
    let reply = a11y
        .call_method(
            Some("org.freedesktop.DBus"),
            "/org/freedesktop/DBus",
            Some("org.freedesktop.DBus"),
            "GetConnectionUnixProcessID",
            &(name,),
        )
        .await
        .ok()?;
    let pid: u32 = reply.body().deserialize().ok()?;
    i32::try_from(pid).ok()
}

/// The application of `pid`, `not_found` in words when it exposes no tree.
pub(crate) async fn app(a11y: &Connection, pid: i32) -> Result<Obj, Error> {
    apps(a11y)
        .await
        .into_iter()
        .find(|(_, p)| *p == pid)
        .map(|(obj, _)| obj)
        .ok_or_else(|| no_tree(pid))
}

/// What a call on an app without a tree answers.
pub(crate) fn no_tree(pid: i32) -> Error {
    Error::new(
        ErrorCode::NotFound,
        format!(
            "the app of pid {pid} exposes no accessibility tree: it is not running, or its \
             toolkit has accessibility off (an app started before assistive technologies were \
             turned on needs a restart; some apps, such as those on old toolkits or games, have \
             none); use a screenshot and the mouse instead"
        ),
    )
}

pub(crate) async fn children(a11y: &Connection, obj: &Obj) -> Vec<Obj> {
    call::<_, Vec<(String, OwnedObjectPath)>>(a11y, obj, ACCESSIBLE, "GetChildren", &())
        .await
        .map(|pairs| {
            pairs
                .into_iter()
                .map(Obj::from_pair)
                .filter(|obj| !obj.is_null())
                .collect()
        })
        .unwrap_or_default()
}

pub(crate) async fn child_count(a11y: &Connection, obj: &Obj) -> u32 {
    property::<i32>(a11y, obj, ACCESSIBLE, "ChildCount")
        .await
        .map(|n| u32::try_from(n).unwrap_or(0))
        .unwrap_or(0)
}

/// The `index`th child, read fresh.
pub(crate) async fn child(a11y: &Connection, obj: &Obj, index: u32) -> Option<Obj> {
    let index = i32::try_from(index).ok()?;
    call::<_, (String, OwnedObjectPath)>(a11y, obj, ACCESSIBLE, "GetChildAtIndex", &(index,))
        .await
        .ok()
        .map(Obj::from_pair)
        .filter(|obj| !obj.is_null())
}

pub(crate) async fn role_name(a11y: &Connection, obj: &Obj) -> zbus::Result<String> {
    call(a11y, obj, ACCESSIBLE, "GetRoleName", &()).await
}

pub(crate) async fn states(a11y: &Connection, obj: &Obj) -> States {
    States(
        call(a11y, obj, ACCESSIBLE, "GetState", &())
            .await
            .unwrap_or_default(),
    )
}

pub(crate) async fn interfaces(a11y: &Connection, obj: &Obj) -> Vec<String> {
    call(a11y, obj, ACCESSIBLE, "GetInterfaces", &())
        .await
        .unwrap_or_default()
}

/// The names of its actions, in `DoAction` order.
pub(crate) async fn action_names(a11y: &Connection, obj: &Obj) -> Vec<String> {
    call::<_, Vec<(String, String, String)>>(a11y, obj, ACTION, "GetActions", &())
        .await
        .map(|actions| actions.into_iter().map(|(name, _, _)| name).collect())
        .unwrap_or_default()
}

async fn text(a11y: &Connection, obj: &Obj, key: &str) -> Option<String> {
    property::<String>(a11y, obj, ACCESSIBLE, key)
        .await
        .ok()
        .filter(|t| !t.trim().is_empty())
        .map(clip)
}

/// One element's attributes; an element that does not answer reads as `AXUnknown` with nothing.
pub(crate) async fn read(a11y: &Connection, obj: &Obj) -> Element {
    let Ok(atspi_role) = role_name(a11y, obj).await else {
        return Element {
            role: "AXUnknown".to_owned(),
            ..Element::default()
        };
    };
    let states = states(a11y, obj).await;
    let interfaces = interfaces(a11y, obj).await;
    let has = |name: &str| interfaces.iter().any(|i| i == name);
    let role = roles::ax_role(&atspi_role, states.has(State::MultiLine));
    let frame = if has(COMPONENT) {
        call::<_, (i32, i32, i32, i32)>(a11y, obj, COMPONENT, "GetExtents", &(SCREEN,))
            .await
            .ok()
            .filter(|&(_, _, w, h)| w > 0 && h > 0)
            .map(|(x, y, w, h)| Rect::new(f64::from(x), f64::from(y), f64::from(w), f64::from(h)))
    } else {
        None
    };
    let actions = if has(ACTION) {
        let field = Element::new(&role).takes_text();
        roles::ax_actions(&action_names(a11y, obj).await, field)
    } else {
        Vec::new()
    };
    let value = value(a11y, obj, &atspi_role, &states, &has).await;
    Element {
        path: Vec::new(),
        role,
        subrole: Some(atspi_role),
        title: text(a11y, obj, "Name").await,
        value,
        description: text(a11y, obj, "Description").await,
        frame,
        enabled: states.enabled(),
        focused: states.has(State::Focused),
        selected: states
            .has(State::Selectable)
            .then(|| states.has(State::Selected)),
        expanded: states
            .has(State::Expandable)
            .then(|| states.has(State::Expanded)),
        actions,
        ..Element::default()
    }
}

async fn value(
    a11y: &Connection,
    obj: &Obj,
    atspi_role: &str,
    states: &States,
    has: &impl Fn(&str) -> bool,
) -> Option<String> {
    if atspi_role == "password text" {
        return None;
    }
    if matches!(
        atspi_role,
        "check box"
            | "radio button"
            | "toggle button"
            | "switch"
            | "check menu item"
            | "radio menu item"
    ) {
        return Some(if states.has(State::Checked) { "1" } else { "0" }.to_owned());
    }
    if has(TEXT) {
        let end = i32::try_from(MAX_TEXT + 1).unwrap_or(i32::MAX);
        if let Ok(text) = call::<_, String>(a11y, obj, TEXT, "GetText", &(0i32, end)).await {
            return (!text.is_empty()).then(|| clip(text));
        }
    }
    if has(VALUE)
        && let Ok(number) = property::<f64>(a11y, obj, VALUE, "CurrentValue").await
    {
        return Some(number.to_string());
    }
    None
}

/// Every top-level window of every app: role, title and frame, keyed by pid.
pub(crate) async fn windows(a11y: &Connection) -> Vec<(i32, String, Element)> {
    let mut found = Vec::new();
    for (app, pid) in apps(a11y).await {
        let name = text(a11y, &app, "Name").await.unwrap_or_default();
        for window in children(a11y, &app).await {
            let element = read(a11y, &window).await;
            if element.role == "AXWindow" {
                found.push((pid, name.clone(), element));
            }
        }
    }
    found
}

/// The app's name, as the bus gives it.
pub(crate) async fn name(a11y: &Connection, obj: &Obj) -> Option<String> {
    text(a11y, obj, "Name").await
}
