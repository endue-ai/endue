//! computer.apps.icons (ADR 0924): apps' icons and names, as Finder and the Dock show them, for a
//! page that lists apps (the Computer page's own apps, what agents did and in which app). An app is
//! named by its bundle id or its name; a name is looked for among the running apps first, then the
//! installed ones, and only a name the app goes by counts, so no other app's icon stands in for it.

use base64::Engine as _;
use desk_bridge::{
    ComputerAppIcon, ComputerAppIconMediaType, ComputerAppsIconsParams, ComputerAppsIconsResult,
};
use desk_computer::apps::{App, Installed};
use desk_computer::{Computer, ErrorCode};

use super::read::holds;
use crate::handler::{Answer, Core, json, sys_error};
use crate::perm::Target;

/// An icon's side in points when the call names none.
const SIDE: u64 = 32;

/// The bundle id and the shown name of the app `app` names among `running`, then among
/// `installed` (read only when needed).
fn found(
    app: &str,
    running: &[App],
    installed: &mut Option<Vec<Installed>>,
    computer: &dyn Computer,
) -> Option<(String, String)> {
    let same = |a: &str| a.eq_ignore_ascii_case(app);
    let live = running.iter().find_map(|one| {
        let id = one.bundle_id.as_deref()?;
        (same(id) || same(&one.name)).then(|| (id.to_owned(), one.name.clone()))
    });
    if live.is_some() {
        return live;
    }
    let listed = installed.get_or_insert_with(|| computer.installed().unwrap_or_default());
    listed
        .iter()
        .find(|one| same(&one.bundle_id) || one.names.iter().any(|name| same(name)))
        .map(|one| (one.bundle_id.clone(), one.name().to_owned()))
}

impl Core {
    pub(crate) fn computer_icons(&self, caller: &str, params: ComputerAppsIconsParams) -> Answer {
        let computer = self.seeing(caller, &params.scope, Target::None)?;
        let side = u32::try_from(params.size.unwrap_or(SIDE)).unwrap_or(32);
        let running = computer.apps().unwrap_or_default();
        let mut installed = None;
        let mut icons = Vec::new();
        for app in params.apps {
            let Some((id, name)) = found(&app, &running, &mut installed, computer.as_ref()) else {
                continue;
            };
            if !holds(&params.scope, Some(&id)) {
                continue;
            }
            match computer.icon(&id, side * 2) {
                Ok(Some(png)) => icons.push(ComputerAppIcon {
                    app,
                    bundle_id: id,
                    name,
                    image: base64::engine::general_purpose::STANDARD.encode(png),
                    media_type: ComputerAppIconMediaType::ImagePng,
                }),
                Ok(None) => {}
                Err(error) if error.code == ErrorCode::Unsupported => {
                    return Err(sys_error(error));
                }
                // One icon that cannot be drawn leaves that app out, not the others.
                Err(_) => {}
            }
        }
        json(ComputerAppsIconsResult { icons })
    }
}
