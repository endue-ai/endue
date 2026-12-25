//! The acts on one element, a text `field` or not, over AT-SPI: an action by its AX name (`DoAction`,
//! `GrabFocus` for a raise, the Value interface for increment and decrement), and a setting (`SetTextContents`, a
//! number for a Value, `GrabFocus`).

use zbus::Connection;

use super::atspi::{self, ACTION, COMPONENT, EDITABLE_TEXT, Obj, VALUE};
use super::{bus, roles};
use crate::ax::{AxAction, Setting};
use crate::{Error, ErrorCode, invalid};

pub(super) async fn perform(
    a11y: &Connection,
    obj: &Obj,
    action: AxAction,
    field: bool,
    what: &str,
) -> Result<(), Error> {
    let interfaces = atspi::interfaces(a11y, obj).await;
    let has = |name: &str| interfaces.iter().any(|i| i == name);
    if matches!(action, AxAction::Increment | AxAction::Decrement) && has(VALUE) {
        return step_value(a11y, obj, action == AxAction::Increment, what).await;
    }
    let names = if has(ACTION) {
        atspi::action_names(a11y, obj).await
    } else {
        Vec::new()
    };
    if let Some(index) = roles::action_index(&names, action, field) {
        let index = i32::try_from(index).unwrap_or(i32::MAX);
        let done: bool = atspi::call(a11y, obj, ACTION, "DoAction", &(index,))
            .await
            .map_err(|e| bus::failed(what, &e))?;
        return if done {
            Ok(())
        } else {
            Err(Error::new(
                ErrorCode::IoError,
                format!("{what}: the app did not do it"),
            ))
        };
    }
    if action == AxAction::Raise && has(COMPONENT) {
        let done: bool = atspi::call(a11y, obj, COMPONENT, "GrabFocus", &())
            .await
            .map_err(|e| bus::failed(what, &e))?;
        if done {
            return Ok(());
        }
    }
    let offered = if names.is_empty() {
        "none".to_owned()
    } else {
        names.join(", ")
    };
    Err(invalid(format!(
        "{what}: the element does not offer it (its actions: {offered})"
    )))
}

async fn step_value(a11y: &Connection, obj: &Obj, up: bool, what: &str) -> Result<(), Error> {
    let get = |name: &'static str| atspi::property::<f64>(a11y, obj, VALUE, name);
    let current = get("CurrentValue")
        .await
        .map_err(|e| bus::failed(what, &e))?;
    let step = get("MinimumIncrement")
        .await
        .ok()
        .filter(|s| *s > 0.0)
        .unwrap_or(1.0);
    let (min, max) = (
        get("MinimumValue").await.ok(),
        get("MaximumValue").await.ok(),
    );
    let mut next = if up { current + step } else { current - step };
    if let Some(max) = max.filter(|m| *m > f64::MIN) {
        next = next.min(max);
    }
    if let Some(min) = min {
        next = next.max(min);
    }
    set_property(a11y, obj, VALUE, "CurrentValue", next, what).await
}

async fn set_property(
    a11y: &Connection,
    obj: &Obj,
    interface: &str,
    name: &str,
    value: f64,
    what: &str,
) -> Result<(), Error> {
    atspi::call::<_, ()>(
        a11y,
        obj,
        "org.freedesktop.DBus.Properties",
        "Set",
        &(interface, name, zbus::Variant::from(value)),
    )
    .await
    .map_err(|e| bus::failed(what, &e))
}

pub(super) async fn set(
    a11y: &Connection,
    obj: &Obj,
    setting: &Setting,
    what: &str,
) -> Result<(), Error> {
    let interfaces = atspi::interfaces(a11y, obj).await;
    let has = |name: &str| interfaces.iter().any(|i| i == name);
    match setting {
        Setting::Value(text) if has(EDITABLE_TEXT) => {
            let done: bool = atspi::call(
                a11y,
                obj,
                EDITABLE_TEXT,
                "SetTextContents",
                &(text.as_str(),),
            )
            .await
            .map_err(|e| bus::failed(what, &e))?;
            if done {
                Ok(())
            } else {
                Err(invalid(format!("{what}: the app does not let it be set")))
            }
        }
        Setting::Value(text) if has(VALUE) => {
            let number: f64 = text
                .trim()
                .parse()
                .map_err(|_| invalid(format!("{what}: it takes a number, not {text:?}")))?;
            set_property(a11y, obj, VALUE, "CurrentValue", number, what).await
        }
        Setting::Value(_) => Err(invalid(format!("{what}: the app does not let it be set"))),
        Setting::Focused(true) if has(COMPONENT) => {
            let done: bool = atspi::call(a11y, obj, COMPONENT, "GrabFocus", &())
                .await
                .map_err(|e| {
                    let mut error = bus::failed(what, &e);
                    if error.code == ErrorCode::Unsupported {
                        error.message.push_str("; click it instead");
                    }
                    error
                })?;
            if done {
                Ok(())
            } else {
                Err(invalid(format!(
                    "{what}: the app does not let it take the focus"
                )))
            }
        }
        Setting::Focused(true) => Err(invalid(format!("{what}: it cannot take the focus"))),
        Setting::Focused(false) => Err(invalid(format!(
            "{what}: AT-SPI cannot take the focus away; focus another element instead"
        ))),
    }
}
