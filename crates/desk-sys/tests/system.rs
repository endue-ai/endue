//! Acceptance tests of #1097 for desk-sys's `system`: the fake reads and sets each group and
//! records each act, a screenshot's target passes through or is refused, and off macOS, Windows and
//! Linux every call of `os()` is `unsupported`. Nothing here changes this computer.

use desk_sys::ErrorCode;
use desk_sys::system::fake::{Call, FakeSystem};
use desk_sys::system::{self, Act, Appearance, Power, Shot, Sound, System};

#[test]
fn the_fake_reads_and_sets_each_group() {
    let power = Power {
        battery: true,
        charge: Some(64),
        charging: Some(false),
        minutes_left: Some(190),
    };
    let fake = FakeSystem::new().with_power(power);
    let before = system::state(&fake).unwrap();
    assert_eq!(
        before.sound,
        Sound {
            volume: 50,
            muted: false
        }
    );
    assert_eq!(before.appearance, Appearance::Light);
    assert_eq!(before.power, power);

    fake.set_volume(30).unwrap();
    assert_eq!(fake.sound().unwrap().volume, 30);
    fake.set_volume(250).unwrap();
    assert_eq!(fake.sound().unwrap().volume, 100, "clamped to 100");
    fake.set_volume(0).unwrap();
    fake.set_muted(true).unwrap();
    assert!(fake.sound().unwrap().muted);
    fake.set_appearance(Appearance::Dark).unwrap();
    assert_eq!(fake.appearance().unwrap(), Appearance::Dark);

    let acts = [
        Act::SleepDisplay,
        Act::Lock,
        Act::Sleep,
        Act::Restart,
        Act::ShutDown,
        Act::LogOut,
        Act::Screenshot(Shot::Clipboard),
    ];
    for act in &acts {
        fake.act(act).unwrap();
    }
    assert_eq!(fake.acts(), acts);
    assert_eq!(
        fake.calls()[..5],
        [
            Call::Volume(30),
            Call::Volume(100),
            Call::Volume(0),
            Call::Muted(true),
            Call::Appearance(Appearance::Dark),
        ]
    );
}

#[test]
fn a_screenshot_goes_to_the_named_file_or_the_clipboard() {
    let fake = FakeSystem::new();
    assert_eq!(Shot::parse(None).unwrap(), Shot::Clipboard);
    assert_eq!(Shot::parse(Some("clipboard")).unwrap(), Shot::Clipboard);

    let file = std::env::temp_dir().join(format!("desk-sys-shot-{}.png", std::process::id()));
    let to = Shot::parse(file.to_str()).unwrap();
    assert_eq!(to, Shot::File(file.clone()));
    fake.act(&Act::Screenshot(to.clone())).unwrap();
    assert_eq!(fake.acts(), [Act::Screenshot(to)]);

    let relative = Shot::parse(Some("shots/screen.png")).unwrap_err();
    assert_eq!(relative.code, ErrorCode::InvalidParams);
    let relative = fake
        .act(&Act::Screenshot(Shot::File("screen.png".into())))
        .unwrap_err();
    assert_eq!(relative.code, ErrorCode::InvalidParams);

    // A screenshot never overwrites.
    std::fs::write(&file, b"kept").unwrap();
    let there = fake.act(&Act::Screenshot(Shot::File(file.clone())));
    assert_eq!(there.unwrap_err().code, ErrorCode::AlreadyExists);
    assert_eq!(std::fs::read(&file).unwrap(), b"kept");
    std::fs::remove_file(&file).unwrap();
    assert_eq!(fake.acts().len(), 1);
}

#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
#[test]
fn os_answers_unsupported_elsewhere() {
    let os = system::os();
    let codes = [
        os.sound().map(drop).unwrap_err().code,
        os.set_volume(30).unwrap_err().code,
        os.set_muted(true).unwrap_err().code,
        os.appearance().map(drop).unwrap_err().code,
        os.set_appearance(Appearance::Dark).unwrap_err().code,
        os.power().map(drop).unwrap_err().code,
        os.act(&Act::Lock).unwrap_err().code,
        os.act(&Act::Screenshot(Shot::Clipboard)).unwrap_err().code,
        system::state(os.as_ref()).map(drop).unwrap_err().code,
    ];
    assert!(codes.iter().all(|code| *code == ErrorCode::Unsupported));
}

/// On a Mac, by hand: sets the volume to 30 and the dark appearance, reads them back, then puts
/// both back as they were. `cargo test -p desk-sys --features system --test system -- --ignored`
#[cfg(target_os = "macos")]
#[test]
#[ignore = "changes this Mac's volume and appearance for a moment"]
fn a_mac_sets_and_reads_back_the_volume_and_the_appearance() {
    let os = system::os();
    let before = system::state(os.as_ref()).unwrap();
    os.set_volume(30).unwrap();
    assert_eq!(os.sound().unwrap().volume, 30);
    os.set_appearance(Appearance::Dark).unwrap();
    assert_eq!(os.appearance().unwrap(), Appearance::Dark);
    os.set_volume(before.sound.volume).unwrap();
    os.set_appearance(before.appearance).unwrap();
}

/// #1099: the fake reads and sets the radios, the brightness and do-not-disturb, records holds and
/// panes, and answers `unsupported` for what it lacks, changing nothing.
#[test]
fn the_fake_reads_and_sets_radios_brightness_and_focus() {
    let fake = FakeSystem::new();
    let wifi = fake.wifi().unwrap().unwrap();
    assert!(wifi.on);
    assert_eq!(wifi.network.as_deref(), Some("Home"));
    let bluetooth = fake.bluetooth().unwrap();
    assert!(bluetooth.on && bluetooth.devices.len() == 2);
    assert_eq!(fake.brightness().unwrap(), 70);
    assert!(!fake.focus().unwrap());

    fake.set_wifi(false).unwrap();
    assert_eq!(fake.wifi().unwrap().unwrap().network, None);
    fake.set_bluetooth(false).unwrap();
    fake.set_brightness(150).unwrap();
    assert_eq!(fake.brightness().unwrap(), 100);
    fake.set_focus(true).unwrap();
    fake.keep_awake(Some(60)).unwrap();
    fake.keep_awake(None).unwrap();
    fake.open_pane(system::Pane::Wifi).unwrap();
    assert_eq!(
        fake.calls(),
        [
            Call::Wifi(false),
            Call::Bluetooth(false),
            Call::Brightness(100),
            Call::Focus(true),
            Call::Awake(Some(60)),
            Call::Awake(None),
            Call::Pane(system::Pane::Wifi),
        ]
    );

    let lacking = FakeSystem::new().lacking("set_bluetooth").without_wifi();
    let refused = lacking.set_bluetooth(false).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Unsupported);
    assert!(refused.message.contains("settings pane"));
    assert!(lacking.bluetooth().unwrap().on, "nothing changed");
    assert_eq!(lacking.wifi().unwrap(), None);
    assert!(lacking.calls().is_empty());
}

#[test]
fn the_unsupported_system_has_no_way_for_the_radios_either() {
    let none = system::Unsupported;
    assert_eq!(none.wifi().map_err(|e| e.code), Err(ErrorCode::Unsupported));
    assert_eq!(
        none.set_focus(true).map_err(|e| e.code),
        Err(ErrorCode::Unsupported)
    );
    assert_eq!(
        none.open_pane(system::Pane::Focus).map_err(|e| e.code),
        Err(ErrorCode::Unsupported)
    );
}

/// #1324 (ADR 0660): the fake reads and sets the output device and the input source, refusing an
/// id it does not list, and plays, pauses and skips; a system without a way answers `unsupported`.
#[test]
fn the_fake_picks_the_output_and_the_input_source_and_plays() {
    use system::Media;
    let fake = FakeSystem::new();
    let outputs = fake.outputs().unwrap();
    assert_eq!(outputs.current.as_deref(), Some("BuiltInSpeakerDevice"));
    assert_eq!(outputs.list.len(), 2);
    let sources = fake.input_sources().unwrap();
    assert_eq!(sources.current.as_deref(), Some("com.apple.keylayout.ABC"));

    fake.set_output("AirPods-UID").unwrap();
    assert_eq!(
        fake.outputs().unwrap().current.as_deref(),
        Some("AirPods-UID")
    );
    let korean = "com.apple.inputmethod.Korean.2SetKorean";
    fake.set_input_source(korean).unwrap();
    assert_eq!(
        fake.input_sources().unwrap().current.as_deref(),
        Some(korean)
    );
    let unknown = fake.set_output("Nowhere").unwrap_err();
    assert_eq!(unknown.code, ErrorCode::NotFound);
    assert_eq!(
        fake.set_input_source("com.apple.keylayout.Dvorak")
            .unwrap_err()
            .code,
        ErrorCode::NotFound
    );

    assert!(!fake.playing());
    fake.media(Media::PlayPause).unwrap();
    assert!(fake.playing());
    fake.media(Media::Next).unwrap();
    fake.media(Media::Previous).unwrap();
    fake.media(Media::PlayPause).unwrap();
    assert!(!fake.playing());
    assert_eq!(
        fake.calls(),
        [
            Call::Output("AirPods-UID".into()),
            Call::InputSource(korean.into()),
            Call::Media(Media::PlayPause),
            Call::Media(Media::Next),
            Call::Media(Media::Previous),
            Call::Media(Media::PlayPause),
        ]
    );

    let none = system::Unsupported;
    for code in [
        none.outputs().map(drop).unwrap_err().code,
        none.set_output("AirPods-UID").unwrap_err().code,
        none.input_sources().map(drop).unwrap_err().code,
        none.set_input_source(korean).unwrap_err().code,
        none.media(Media::PlayPause).unwrap_err().code,
        none.open_pane(system::Pane::Keyboard).unwrap_err().code,
    ] {
        assert_eq!(code, ErrorCode::Unsupported);
    }
}

/// On a Mac, by hand: picks another output device and input source, reads each back, puts both
/// back, then pauses and resumes what plays. Start something playing first.
/// `cargo test -p desk-sys --features system --test system -- --ignored picks`
#[cfg(target_os = "macos")]
#[test]
#[ignore = "changes this Mac's output, input source and playback for a moment"]
fn a_mac_picks_and_reads_back_the_output_and_the_input_source() {
    let os = system::os();
    for (read, set) in [
        (
            &(|| os.outputs()) as &dyn Fn() -> Result<system::Choices, desk_sys::Error>,
            &(|id: &str| os.set_output(id)) as &dyn Fn(&str) -> Result<(), desk_sys::Error>,
        ),
        (
            &(|| os.input_sources()),
            &(|id: &str| os.set_input_source(id)),
        ),
    ] {
        let before = read().unwrap();
        let was = before.current.clone().unwrap();
        let Some(other) = before.list.iter().find(|c| c.id != was) else {
            continue;
        };
        set(&other.id).unwrap();
        assert_eq!(read().unwrap().current.as_deref(), Some(other.id.as_str()));
        set(&was).unwrap();
        assert_eq!(read().unwrap().current, Some(was));
    }
    os.media(system::Media::PlayPause).unwrap();
    std::thread::sleep(std::time::Duration::from_secs(2));
    os.media(system::Media::PlayPause).unwrap();
}
