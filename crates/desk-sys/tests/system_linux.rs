//! Acceptance tests of #1126 for Linux's half of `system` (ADR 0492): every command is a fixed
//! program by its full path with fixed arguments, the tools' output reads as the bridge has it, the
//! power comes from a sysfs folder, and a computer without the tools answers `unsupported` in words
//! the person can act on. Tools here are stand-ins in a folder of the test's own; nothing here
//! changes this computer.

use std::fs;
use std::path::{Path, PathBuf};

use desk_sys::ErrorCode;
use desk_sys::system::linux::{
    DIRS, Linux, Op, args, parse_color_scheme, parse_pactl_mute, parse_pactl_volume, parse_wpctl,
    tools, without,
};
use desk_sys::system::{Act, Appearance, Power, Shot, Sound, System, power_from};

struct Temp(PathBuf);

impl Temp {
    fn new(name: &str) -> Self {
        let dir =
            std::env::temp_dir().join(format!("desk-sys-linux-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn every_op() -> Vec<Op> {
    let mut ops = vec![
        Op::ReadSound,
        Op::ReadMute,
        Op::SetVolume(250),
        Op::SetMuted(true),
        Op::ReadAppearance,
        Op::SetAppearance(Appearance::Dark),
    ];
    for act in [
        Act::SleepDisplay,
        Act::Lock,
        Act::Sleep,
        Act::Restart,
        Act::ShutDown,
        Act::LogOut,
        Act::Screenshot(Shot::Clipboard),
        Act::Screenshot(Shot::File("/tmp/a b.png".into())),
    ] {
        ops.push(Op::Act(act));
    }
    ops
}

#[test]
fn every_command_is_a_fixed_program_with_fixed_arguments() {
    assert_eq!(DIRS, ["/usr/bin", "/bin"]);
    for op in every_op() {
        let names = tools(&op);
        assert!(!names.is_empty(), "{op:?}");
        for name in names {
            assert!(!name.contains('/'), "{name}");
            assert!(
                !args(name, &op).is_empty() || *name == "grim",
                "{name} {op:?}"
            );
        }
        assert!(!without(&op).is_empty());
    }
    assert_eq!(
        args("wpctl", &Op::SetVolume(250)),
        ["set-volume", "@DEFAULT_AUDIO_SINK@", "1.00"]
    );
    assert_eq!(
        args("wpctl", &Op::SetVolume(7)),
        ["set-volume", "@DEFAULT_AUDIO_SINK@", "0.07"]
    );
    assert_eq!(
        args("pactl", &Op::SetVolume(40)),
        ["set-sink-volume", "@DEFAULT_SINK@", "40%"]
    );
    assert_eq!(
        args("gsettings", &Op::SetAppearance(Appearance::Dark)),
        [
            "set",
            "org.gnome.desktop.interface",
            "color-scheme",
            "prefer-dark"
        ]
    );
    assert_eq!(args("loginctl", &Op::Act(Act::Lock)), ["lock-session"]);
    assert_eq!(args("systemctl", &Op::Act(Act::Restart)), ["reboot"]);
    assert_eq!(args("systemctl", &Op::Act(Act::ShutDown)), ["poweroff"]);
    let shot = Op::Act(Act::Screenshot(Shot::File("/tmp/a b.png".into())));
    assert_eq!(args("gnome-screenshot", &shot), ["-f", "/tmp/a b.png"]);
    assert_eq!(args("grim", &shot), ["/tmp/a b.png"]);
}

#[test]
fn the_tools_output_reads_as_sound_and_appearance() {
    assert_eq!(
        parse_wpctl("Volume: 0.40\n"),
        Some(Sound {
            volume: 40,
            muted: false
        })
    );
    assert_eq!(
        parse_wpctl("Volume: 1.20 [MUTED]\n"),
        Some(Sound {
            volume: 100,
            muted: true
        })
    );
    assert_eq!(parse_wpctl("nothing"), None);
    let pactl = "Volume: front-left: 26214 /  40% / -23.88 dB,   front-right: 26214 /  40% / -23.88 dB\n        balance 0.00\n";
    assert_eq!(parse_pactl_volume(pactl), Some(40));
    assert_eq!(parse_pactl_mute("Mute: yes\n"), Some(true));
    assert_eq!(parse_pactl_mute("Mute: no\n"), Some(false));
    assert_eq!(parse_color_scheme("'prefer-dark'\n"), Appearance::Dark);
    assert_eq!(parse_color_scheme("'default'\n"), Appearance::Light);
}

fn supply(root: &Path, name: &str, files: &[(&str, &str)]) {
    let dir = root.join(name);
    fs::create_dir_all(&dir).unwrap();
    for (file, text) in files {
        fs::write(dir.join(file), format!("{text}\n")).unwrap();
    }
}

#[test]
fn the_power_comes_from_the_kernels_supplies() {
    let temp = Temp::new("power");
    let root = &temp.0;
    assert_eq!(power_from(&root.join("none")), Power::default());
    supply(root, "AC", &[("type", "Mains"), ("online", "0")]);
    supply(
        root,
        "BAT0",
        &[
            ("type", "Battery"),
            ("status", "Discharging"),
            ("capacity", "87"),
            ("energy_now", "40000000"),
            ("energy_full", "50000000"),
            ("power_now", "8000000"),
        ],
    );
    // A mouse's battery is not the computer's.
    supply(
        root,
        "hidpp_battery_0",
        &[("type", "Battery"), ("scope", "Device"), ("capacity", "5")],
    );
    let on_battery = power_from(root);
    assert_eq!(
        on_battery,
        Power {
            battery: true,
            charge: Some(87),
            charging: Some(false),
            minutes_left: Some(300)
        }
    );
    supply(root, "AC", &[("online", "1")]);
    supply(root, "BAT0", &[("status", "Charging")]);
    let charging = power_from(root);
    assert_eq!(
        (charging.battery, charging.charging, charging.minutes_left),
        (false, Some(true), Some(75))
    );
    supply(root, "BAT0", &[("status", "Full")]);
    assert_eq!(power_from(root).minutes_left, None);
}

#[test]
fn a_linux_without_the_tools_says_where_to_do_it() {
    let temp = Temp::new("bare");
    let bare = Linux::at(vec![temp.0.clone()], temp.0.join("power"));
    let unsupported = |result: Result<(), desk_sys::Error>| {
        let error = result.unwrap_err();
        assert_eq!(error.code, ErrorCode::Unsupported);
        error.message
    };
    let said = unsupported(bare.sound().map(drop));
    assert!(
        said.contains("wpctl") && said.contains("sound menu"),
        "{said}"
    );
    unsupported(bare.set_volume(30));
    let said = unsupported(bare.set_appearance(Appearance::Dark));
    assert!(said.contains("appearance settings"), "{said}");
    let said = unsupported(bare.act(&Act::Lock));
    assert!(said.contains("system menu"), "{said}");
    let said = unsupported(bare.act(&Act::Screenshot(Shot::Clipboard)));
    assert!(said.contains("Print Screen"), "{said}");
    // The power is read without a tool.
    assert_eq!(bare.power(), Ok(Power::default()));
    // A relative screenshot path is refused before any tool is looked for.
    let relative = bare.act(&Act::Screenshot(Shot::File("shot.png".into())));
    assert_eq!(relative.unwrap_err().code, ErrorCode::InvalidParams);
}

#[cfg(unix)]
#[test]
fn a_linux_runs_the_first_tool_it_has_by_its_full_path() {
    use std::os::unix::fs::PermissionsExt;
    let temp = Temp::new("tools");
    let bin = temp.0.join("bin");
    fs::create_dir_all(&bin).unwrap();
    let log = temp.0.join("log");
    // Only pactl is there: it answers as PulseAudio does and notes how it was called.
    let pactl = format!(
        "#!/bin/sh\necho \"$0 $*\" >> {log}\ncase \"$1\" in\nget-sink-volume) echo 'Volume: front-left: 19661 /  30% / -31.37 dB';;\nget-sink-mute) echo 'Mute: no';;\nesac\n",
        log = log.display()
    );
    fs::write(bin.join("pactl"), pactl).unwrap();
    fs::set_permissions(bin.join("pactl"), fs::Permissions::from_mode(0o755)).unwrap();
    let linux = Linux::at(
        vec![temp.0.join("missing"), bin.clone()],
        temp.0.join("power"),
    );
    assert_eq!(
        linux.sound(),
        Ok(Sound {
            volume: 30,
            muted: false
        })
    );
    linux.set_volume(55).unwrap();
    linux.set_muted(true).unwrap();
    let calls = fs::read_to_string(&log).unwrap();
    let pactl = bin.join("pactl");
    let expected = [
        "get-sink-volume @DEFAULT_SINK@",
        "get-sink-mute @DEFAULT_SINK@",
        "set-sink-volume @DEFAULT_SINK@ 55%",
        "set-sink-mute @DEFAULT_SINK@ 1",
    ]
    .map(|args| format!("{} {args}", pactl.display()));
    assert_eq!(calls.lines().collect::<Vec<_>>(), expected);
}
