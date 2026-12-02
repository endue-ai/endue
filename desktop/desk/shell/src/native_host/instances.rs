//! Which process draws a native window (ADR 0441).

use desk_bridge::{AppKind, SurfaceInstances};

use super::NativeHost;

impl NativeHost {
    pub(super) fn process_key(&self, window: &str) -> Option<String> {
        let app = desk_wm::app_of(window);
        let installed = self.desk.core.apps();
        let manifest = installed.iter().find(|p| p.id == app)?.manifest.as_ref()?;
        if manifest.kind != AppKind::Native {
            return None;
        }
        let first = manifest
            .surfaces
            .as_ref()
            .and_then(|surfaces| surfaces.first());
        Some(key_for(window, first.and_then(|s| s.instances)).to_owned())
    }
}

/// Programs that declared multiple windows keep their shared process. A program written to
/// draw one window gets a separate process for each window the person asks to open.
fn key_for(window: &str, instances: Option<SurfaceInstances>) -> &str {
    match instances {
        Some(SurfaceInstances::Many | SurfaceInstances::PerFile) => desk_wm::app_of(window),
        Some(SurfaceInstances::One) | None => window,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_apps_that_declared_several_windows_share_their_process() {
        let window = "example.native@2";
        for policy in [None, Some(SurfaceInstances::One)] {
            assert_eq!(key_for(window, policy), window);
        }
        for policy in [SurfaceInstances::Many, SurfaceInstances::PerFile] {
            assert_eq!(key_for(window, Some(policy)), "example.native");
        }
    }
}
