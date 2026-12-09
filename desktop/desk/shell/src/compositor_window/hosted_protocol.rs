//! The hosted desk's words with the surfaces: a step as the protocol's message (`specs/surface/v0`),
//! the app and surface a surface host names, and a frame as `desk-wm` reads it.

use desk_surface::generated::CompositorMessage;
use desk_wm::{FrameDoc, Step};
use serde_json::json;

use super::super::report::FrameReport;

/// A step as the protocol's message; `None` for a load, which is the web host's own.
pub fn message(step: &Step) -> Option<CompositorMessage> {
    let size = |(w, h): (u32, u32)| json!({ "width": w, "height": h });
    let value = match step {
        Step::Load { .. } => return None,
        Step::Create {
            surface,
            app,
            view,
            size: s,
            scale,
            hidden,
        } => json!({ "type": "create", "surface": surface, "app": app, "view": view,
            "size": size(*s), "scale": scale, "format": "bgra8", "hidden": hidden }),
        Step::Resize {
            surface,
            size: s,
            scale,
        } => json!({ "type": "resize", "surface": surface, "size": size(*s), "scale": scale }),
        Step::Wake {
            surface,
            size: s,
            scale,
        } => json!({ "type": "wake", "surface": surface, "size": size(*s), "scale": scale }),
        Step::Show { surface } => json!({ "type": "show", "surface": surface }),
        Step::Hide { surface } => json!({ "type": "hide", "surface": surface }),
        Step::Sleep { surface } => json!({ "type": "sleep", "surface": surface }),
        Step::Destroy { surface } => json!({ "type": "destroy", "surface": surface }),
    };
    serde_json::from_value(value).ok()
}

/// The app id and the manifest's surface a surface host names.
pub fn owner(host: &str) -> Option<(String, String)> {
    match desk_web::app_scheme::hosts::Host::parse(Some(host))? {
        desk_web::app_scheme::hosts::Host::Surface { surface, app, .. } => {
            Some((app, surface.to_owned()))
        }
        _ => None,
    }
}

/// A frame as `desk-wm` reads it: only an app surface's host names one.
pub fn doc(frame: &FrameReport) -> Option<FrameDoc> {
    let (_, view) = owner(&frame.host)?;
    Some(FrameDoc {
        app: frame.app.clone(),
        surface: frame.host.clone(),
        view,
        src: frame.src.clone(),
        loads: frame.loads,
        state: frame.state,
    })
}
