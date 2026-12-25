//! Acts on the computer itself that have no accessibility element: sound, appearance, the lock,
//! a screenshot, restart and log out. Each goes through `desk-sys`'s `system` (ADR 0465), the same
//! functions system.* serves every other caller with; what was heard picks a function and never
//! becomes script. The spoken tiers stay desk-spoken's (ADR 0444).

use desk_spoken::SystemOp;
use desk_sys::ErrorCode;
use desk_sys::system::{Act, Appearance, MAX_VOLUME, Shot, System};

use crate::act::End;

/// How much "louder" and "quieter" change the volume.
const STEP: u8 = 10;

/// Run `op` on `system`. What it has no function for (brightness, Do Not Disturb) and what this
/// computer cannot do go to Eris.
pub(crate) fn run(system: &dyn System, op: SystemOp) -> End {
    let done = match op {
        SystemOp::VolumeUp => system
            .sound()
            .and_then(|sound| system.set_volume(sound.volume.saturating_add(STEP).min(MAX_VOLUME))),
        SystemOp::VolumeDown => system
            .sound()
            .and_then(|sound| system.set_volume(sound.volume.saturating_sub(STEP))),
        SystemOp::Mute => system.set_muted(true),
        SystemOp::DarkMode(on) => system.set_appearance(if on {
            Appearance::Dark
        } else {
            Appearance::Light
        }),
        SystemOp::Lock => system.act(&Act::Lock),
        SystemOp::Screenshot => system.act(&Act::Screenshot(Shot::Clipboard)),
        SystemOp::Restart => system.act(&Act::Restart),
        SystemOp::LogOut => system.act(&Act::LogOut),
        SystemOp::Brighter | SystemOp::Dimmer | SystemOp::DoNotDisturb(_) => return End::Eris,
    };
    match done {
        Ok(()) => End::Done,
        Err(error) if error.code == ErrorCode::Unsupported => End::Eris,
        Err(error) => End::Failed(error.message),
    }
}

#[cfg(test)]
mod tests {
    use desk_sys::system::fake::{Call, FakeSystem};
    use desk_sys::system::{Sound, Unsupported};

    use super::*;

    #[test]
    fn each_spoken_act_is_one_function_of_the_system() {
        let fake = FakeSystem::new();
        for op in [
            SystemOp::VolumeUp,
            SystemOp::VolumeDown,
            SystemOp::VolumeDown,
            SystemOp::Mute,
            SystemOp::DarkMode(true),
            SystemOp::Lock,
            SystemOp::Screenshot,
            SystemOp::Restart,
            SystemOp::LogOut,
        ] {
            assert_eq!(run(&fake, op), End::Done, "{op:?}");
        }
        assert_eq!(
            fake.calls(),
            [
                Call::Volume(60),
                Call::Volume(50),
                Call::Volume(40),
                Call::Muted(true),
                Call::Appearance(Appearance::Dark),
                Call::Act(Act::Lock),
                Call::Act(Act::Screenshot(Shot::Clipboard)),
                Call::Act(Act::Restart),
                Call::Act(Act::LogOut),
            ]
        );
        let sound = fake.sound().unwrap();
        assert_eq!(
            sound,
            Sound {
                volume: 40,
                muted: true
            }
        );
        for op in [
            SystemOp::Brighter,
            SystemOp::Dimmer,
            SystemOp::DoNotDisturb(true),
        ] {
            assert_eq!(run(&fake, op), End::Eris);
        }
        assert_eq!(run(&Unsupported, SystemOp::Mute), End::Eris);
    }
}
