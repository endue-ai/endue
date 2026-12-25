use std::io;
use std::path::PathBuf;
use std::sync::Mutex;

use desk_bridge::{AppInfo, AppStatus};
use desk_compositor::{FontStack, Fonts};

use super::{Brought, ThemeFonts, style, themed};

const AMBER: &str = "endue.theme-amber";
const PAPER: &str = "endue.theme-paper";

fn repo(path: &str) -> PathBuf {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    root.join(path)
}

/// A theme that comes with the desk, as the core lists it.
fn app(id: &str) -> AppInfo {
    let folder = format!("apps/{}", id.trim_start_matches("endue."));
    let manifest = std::fs::read(repo(&folder).join("app.json")).unwrap();
    AppInfo {
        id: id.to_owned(),
        status: AppStatus::Ready,
        enabled: true,
        built_in: true,
        revision: 1,
        manifest: serde_json::from_slice(&manifest).unwrap(),
        error: None,
        folder: None,
        held_off: None,
        auto_start: None,
        temporary: None,
        origin: None,
        installed: None,
    }
}

fn brought(theme: &str) -> Brought {
    Brought::of(theme, vec![app(AMBER), app(PAPER)])
}

/// One of the theme's own files.
fn file(theme: &str) -> impl Fn(&str) -> io::Result<Vec<u8>> {
    let folder = repo("apps").join(theme.trim_start_matches("endue."));
    move |src| std::fs::read(folder.join(src))
}

/// A machine whose one font is Inter.
fn machine() -> Mutex<Option<Fonts>> {
    let inter = std::fs::read(repo("crates/desk-compositor/tests/fonts/inter.ttf")).unwrap();
    Mutex::new(Some(Fonts::from_data([inter])))
}

/// The family text in each of the two themes' fonts is set in.
fn families(fonts: &mut Fonts) -> [String; 2] {
    let stacks = [r#""IBM Plex Mono", monospace"#, r#""Literata", serif"#];
    stacks.map(|stack| fonts.family_of(&FontStack::new(stack)))
}

#[test]
fn a_themes_fonts_come_and_go_with_it() {
    let machine = machine();
    let mut asked = ThemeFonts::default();
    let faces = |fonts: &[_]| themed(&machine, fonts).faces();
    let without = faces(&[]);
    for (turn, (theme, families_now)) in [
        (AMBER, ["IBM Plex Mono", "Inter"]),
        (PAPER, ["Inter", "Literata"]),
        ("", ["Inter", "Inter"]),
        (AMBER, ["IBM Plex Mono", "Inter"]),
    ]
    .into_iter()
    .enumerate()
    {
        let brought = brought(theme);
        assert_eq!(brought.app, theme, "whose files they are");
        assert_eq!(asked.ask(&brought), Some(turn as u64 + 1), "{theme}");
        assert_eq!(asked.ask(&brought), None, "asked for already");
        let fonts = brought.read(file(theme));
        assert_eq!(fonts.len(), brought.fonts.len(), "all are read");
        let mut set = themed(&machine, &fonts);
        assert_eq!(families(&mut set), families_now, "{theme}");
        let upright = usize::from(!theme.is_empty());
        assert_eq!(set.faces(), without + upright, "no italic, and none before");
    }

    // Its files changed.
    let mut newer = app(AMBER);
    newer.revision += 1;
    let newer = Brought::of(AMBER, vec![newer]);
    assert_eq!(asked.ask(&newer), Some(5));
    // A theme that is not there, or brings no fonts, has none.
    assert_eq!(
        Brought::of("endue.gone", vec![app(AMBER)]),
        Brought::default()
    );
    for fonts in [None, Some(Vec::new())] {
        let mut plain = app(AMBER);
        let theme = plain.manifest.as_mut().and_then(|m| m.theme.as_mut());
        theme.unwrap().r#type.as_mut().unwrap().fonts = fonts;
        assert_eq!(Brought::of(AMBER, vec![plain]), Brought::default());
    }

    // One that cannot be read leaves its text in the machine's fonts, and the others are read.
    let amber = brought(AMBER);
    let missing = |_: &str| Err(io::Error::from(io::ErrorKind::NotFound));
    let cut = |src: &str| file(AMBER)(src).map(|all| all[..all.len() / 2].to_vec());
    let junk = |_: &str| Ok(b"wOF2 but no font".to_vec());
    let empty = |_: &str| Ok(Vec::new());
    assert!(amber.read(missing).is_empty());
    assert!(amber.read(cut).is_empty());
    assert!(amber.read(junk).is_empty());
    let none = amber.read(empty);
    assert_eq!(families(&mut themed(&machine, &none)), ["Inter", "Inter"]);
    for there in &amber.fonts {
        let one = |src: &str| match src {
            src if src == there.src => file(AMBER)(src),
            _ => missing(src),
        };
        let one = amber.read(one);
        assert_eq!(one.len(), 1, "{}", there.src);
        let mut set = themed(&machine, &one);
        assert_eq!(families(&mut set), ["IBM Plex Mono", "Inter"]);
    }
}

#[test]
fn a_fonts_weight_is_one_or_a_range() {
    let listed = brought(PAPER).fonts;
    let styles: Vec<_> = listed.iter().map(style).collect();
    assert_eq!(styles, [((200, 900), false), ((200, 900), true)]);
    for (weight, weights) in [(None, (400, 400)), (Some("700"), (700, 700))] {
        let mut font = listed[0].clone();
        (font.weight, font.style) = (weight.map(str::to_owned), None);
        assert_eq!(style(&font), (weights, false));
    }
}
