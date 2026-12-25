//! Acceptance tests of #1126 for Windows's half of `system` (ADR 0492), the parts every platform
//! reads: restart, shut down and log out are `shutdown.exe` by its full path, the power status
//! and the volume read as the bridge has them, and a screenshot is `unsupported` in words. The
//! calls into Windows themselves are checked by hand (docs/qa/voice-windows-linux.md).

use std::path::Path;

use desk_sys::system::windows::{NO_SCREENSHOT, PERSONALIZE, power, scalar, shutdown, volume};
use desk_sys::system::{Act, Power, Shot};

#[test]
fn restart_shut_down_and_log_out_are_shutdown_exe_by_its_full_path() {
    let root = Path::new(r"C:\Windows");
    let (program, args) = shutdown(root, &Act::Restart).unwrap();
    assert_eq!(program, root.join("System32").join("shutdown.exe"));
    assert_eq!(args, ["/r", "/t", "0"]);
    assert_eq!(shutdown(root, &Act::ShutDown).unwrap().1, ["/s", "/t", "0"]);
    assert_eq!(shutdown(root, &Act::LogOut).unwrap().1, ["/l"]);
    for act in [
        Act::Lock,
        Act::Sleep,
        Act::SleepDisplay,
        Act::Screenshot(Shot::Clipboard),
    ] {
        assert!(shutdown(root, &act).is_none(), "{act:?}");
    }
    assert!(PERSONALIZE.ends_with(r"Themes\Personalize"));
    assert!(NO_SCREENSHOT.contains("Windows+Shift+S"));
}

#[test]
fn the_volume_and_the_power_status_read_as_the_bridge_has_them() {
    assert_eq!(scalar(50), 0.5);
    assert_eq!(scalar(250), 1.0);
    assert_eq!(volume(0.404), 40);
    assert_eq!(volume(1.5), 100);
    // A desktop: no system battery.
    assert_eq!(power(1, 128, 255, u32::MAX), Power::default());
    // On battery with 5 h 21 min left.
    assert_eq!(
        power(0, 1, 87, 321 * 60),
        Power {
            battery: true,
            charge: Some(87),
            charging: Some(false),
            minutes_left: Some(321)
        }
    );
    // Plugged in and charging: Windows gives no time to full.
    assert_eq!(
        power(1, 8, 56, u32::MAX),
        Power {
            battery: false,
            charge: Some(56),
            charging: Some(true),
            minutes_left: None
        }
    );
}
