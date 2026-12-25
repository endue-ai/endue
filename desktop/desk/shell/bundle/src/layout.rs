//! The app's folder as CEF wants it on macOS: the desk's program, the engine's framework and the
//! helper apps beside it, each with its Info.plist
//! (<https://bitbucket.org/chromiumembedded/cef/wiki/GeneralUsage.md#markdown-header-macos>).

use std::error::Error;
use std::path::{Path, PathBuf};
use std::{fs, io};

use plist::Dictionary;
use serde::Deserialize;

/// The desk's program in the app, which its helpers are named after.
pub const PROGRAM: &str = "endue-desk";
const FRAMEWORK: &str = "Chromium Embedded Framework.framework";
const ICON: &str = "endue-desk.icns";
/// Without it macOS tells the desk every app's name in this bundle's language, English (ADR 0984).
const OTHERS_NAMES: &str = "CFBundleAllowMixedLocalizations";
/// The apps CEF starts its processes from, by what follows the program's name: a release's five
/// (`scripts/cef-package/config.mjs`).
const HELPERS: [&str; 5] = ["", " (Alerts)", " (GPU)", " (App)", " (Renderer)"];

/// What a release is called too (`packager/packager.json`).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Product {
    pub product_name: String,
    pub identifier: String,
}

/// What the app is made of, each where the build left it.
pub struct Parts {
    pub program: PathBuf,
    pub helper: PathBuf,
    /// The folder that holds CEF's framework.
    pub engine: PathBuf,
    pub icon: PathBuf,
}

/// Lay `parts` out as the app at `app`.
pub fn lay_out(app: &Path, product: &Product, parts: &Parts) -> Result<(), Box<dyn Error>> {
    let mut info = info(product, PROGRAM);
    info.insert("CFBundleIconFile".into(), ICON.into());
    info.extend(as_a_release_says()?);
    program(app, PROGRAM, &parts.program, &info)?;
    let resources = app.join("Contents/Resources");
    fs::create_dir_all(&resources)?;
    copy(&parts.icon, &resources.join(ICON))?;
    let frameworks = app.join("Contents/Frameworks");
    copy_dir(&parts.engine.join(FRAMEWORK), &frameworks.join(FRAMEWORK))?;
    for helper in HELPERS {
        let name = format!("{PROGRAM} Helper{helper}");
        let mut info = self::info(product, &name);
        // Not an app of its own in the Dock.
        info.insert("LSUIElement".into(), "1".into());
        let at = frameworks.join(format!("{name}.app"));
        program(&at, &name, &parts.helper, &info)?;
    }
    Ok(())
}

/// An app at `app` that runs `binary` under the name `name`.
fn program(app: &Path, name: &str, binary: &Path, info: &Dictionary) -> Result<(), Box<dyn Error>> {
    let programs = app.join("Contents/MacOS");
    fs::create_dir_all(&programs)?;
    copy(binary, &programs.join(name))?;
    plist::to_file_xml(app.join("Contents/Info.plist"), info)?;
    Ok(())
}

/// What the app and each of its helpers say of themselves. `LSFileQuarantineEnabled` is not in it, as
/// in a release (ADR 0844): every program the desk starts, a coding agent or a terminal's shell, would
/// inherit it, and Gatekeeper would stop the libraries and tools they write and then load.
fn info(product: &Product, executable: &str) -> Dictionary {
    let mut info = Dictionary::new();
    for (key, value) in [
        ("CFBundleDevelopmentRegion", "English"),
        ("CFBundleDisplayName", &product.product_name),
        ("CFBundleExecutable", executable),
        ("CFBundleIdentifier", &product.identifier),
        ("CFBundleInfoDictionaryVersion", "6.0"),
        ("CFBundleName", &product.product_name),
        ("CFBundlePackageType", "APPL"),
        ("CFBundleShortVersionString", "0.0.0"),
        ("CFBundleSignature", "????"),
        ("CFBundleVersion", "0.0.0"),
        ("LSMinimumSystemVersion", "11.0"),
        ("NSBluetoothAlwaysUsageDescription", executable),
        ("NSCameraUsageDescription", executable),
        ("NSMicrophoneUsageDescription", executable),
        (
            "NSWebBrowserPublicKeyCredentialUsageDescription",
            executable,
        ),
    ] {
        info.insert(key.into(), value.into());
    }
    info.insert("NSSupportsAutomaticGraphicsSwitching".into(), true.into());
    let mut environment = Dictionary::new();
    environment.insert("MallocNanoZone".into(), "0".into());
    info.insert("LSEnvironment".into(), environment.into());
    info
}

/// What the app says as a release does: the words for the APIs the desk calls, since macOS looks for
/// the main app's before it shows a privacy prompt, and that macOS names other apps to it in the
/// person's language.
fn as_a_release_says() -> Result<impl Iterator<Item = (String, plist::Value)>, plist::Error> {
    let release: Dictionary = plist::from_bytes(include_bytes!("../../packager/macos/Info.plist"))?;
    Ok(release
        .into_iter()
        .filter(|(key, _)| key.ends_with("UsageDescription") || key == OTHERS_NAMES))
}

/// Copy the folder `from` to `to` with all it holds.
pub fn copy_dir(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    let entries = fs::read_dir(from).map_err(|why| about(from, &why))?;
    for entry in entries {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            copy(&entry.path(), &target)?;
        }
    }
    Ok(())
}

fn copy(from: &Path, to: &Path) -> io::Result<()> {
    fs::copy(from, to).map_err(|why| about(from, &why))?;
    Ok(())
}

/// `why`, with the file it is about: a binary that was not built, say.
fn about(path: &Path, why: &io::Error) -> io::Error {
    io::Error::new(why.kind(), format!("{}: {why}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const QUARANTINE: &str = "LSFileQuarantineEnabled";

    /// An app laid out in `folder` from stand-ins for what a build leaves.
    fn laid_out(folder: &Path) -> PathBuf {
        let write = |path: &str, bytes: &[u8]| {
            let path = folder.join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, bytes).unwrap();
            path
        };
        let engine = Path::new("engine").join(FRAMEWORK);
        let mut own = Dictionary::new();
        own.insert(QUARANTINE.into(), true.into());
        let mut plist = Vec::new();
        plist::to_writer_xml(&mut plist, &own).unwrap();
        write(
            engine.join("Resources/Info.plist").to_str().unwrap(),
            &plist,
        );
        let parts = Parts {
            program: write("built/endue-desk", b"the desk"),
            helper: write("built/endue-desk-helper", b"the helper"),
            engine: folder.join("engine"),
            icon: write("icon.icns", b"the icon"),
        };
        let product = Product {
            product_name: "endue".into(),
            identifier: "ai.endue.desktop".into(),
        };
        let app = folder.join("endue.app");
        lay_out(&app, &product, &parts).unwrap();
        app
    }

    fn info_of(app: &Path) -> Dictionary {
        plist::from_file(app.join("Contents/Info.plist")).unwrap()
    }

    #[test]
    fn macos_names_other_apps_to_the_development_app_in_the_persons_language() {
        let temp = tempfile::tempdir().unwrap();
        let info = info_of(&laid_out(temp.path()));
        assert_eq!(info[OTHERS_NAMES].as_boolean(), Some(true));
    }

    #[test]
    fn the_development_app_can_ask_for_speech_and_microphone_access() {
        let temp = tempfile::tempdir().unwrap();
        let app = laid_out(temp.path());
        let info = info_of(&app);
        assert_eq!(info["CFBundleExecutable"].as_string(), Some(PROGRAM));
        let program = app.join("Contents/MacOS").join(PROGRAM);
        assert_eq!(fs::read(program).unwrap(), b"the desk");
        let icon = info["CFBundleIconFile"].as_string().unwrap();
        let icon = app.join("Contents/Resources").join(icon);
        assert_eq!(fs::read(icon).unwrap(), b"the icon");
        for key in [
            "NSSpeechRecognitionUsageDescription",
            "NSMicrophoneUsageDescription",
        ] {
            let description = info[key].as_string().unwrap();
            assert!(!description.is_empty());
            assert_ne!(description, PROGRAM);
        }
    }

    #[test]
    fn cef_finds_a_releases_five_helpers_each_with_its_program() {
        let temp = tempfile::tempdir().unwrap();
        let frameworks = laid_out(temp.path()).join("Contents/Frameworks");
        for helper in HELPERS {
            let name = format!("{PROGRAM} Helper{helper}");
            let app = frameworks.join(format!("{name}.app"));
            let info = info_of(&app);
            assert_eq!(info["CFBundleExecutable"].as_string(), Some(&*name));
            assert_eq!(info["LSUIElement"].as_string(), Some("1"));
            let program = app.join("Contents/MacOS").join(&name);
            assert_eq!(fs::read(program).unwrap(), b"the helper");
        }
        // The framework and the helpers, and no app of another name.
        assert_eq!(fs::read_dir(frameworks).unwrap().count(), 1 + HELPERS.len());
        let release = include_str!("../../../../../scripts/cef-package/config.mjs");
        let named = release.matches("{ suffix: \"").count();
        assert_eq!(named, HELPERS.len());
        for helper in HELPERS {
            assert!(
                release.contains(&format!("{{ suffix: \"{helper}\",")),
                "{helper}"
            );
        }
    }

    #[test]
    fn neither_the_development_app_nor_its_helpers_quarantine_what_their_programs_write() {
        let temp = tempfile::tempdir().unwrap();
        let app = laid_out(temp.path());
        let frameworks = app.join("Contents/Frameworks");
        assert!(!info_of(&app).contains_key(QUARANTINE));
        for helper in HELPERS {
            let helper = frameworks.join(format!("{PROGRAM} Helper{helper}.app"));
            assert!(
                !info_of(&helper).contains_key(QUARANTINE),
                "{}",
                helper.display()
            );
        }
        // CEF's framework is signed as it comes: its own Info.plist is copied, never rewritten.
        let own = Path::new(FRAMEWORK).join("Resources/Info.plist");
        assert_eq!(
            fs::read(frameworks.join(&own)).unwrap(),
            fs::read(temp.path().join("engine").join(own)).unwrap()
        );
    }

    #[test]
    fn a_program_that_was_not_built_is_named() {
        let temp = tempfile::tempdir().unwrap();
        let missing = temp.path().join("debug/endue-desk");
        let why = copy(&missing, &temp.path().join("to")).unwrap_err();
        assert_eq!(why.kind(), io::ErrorKind::NotFound);
        assert!(why.to_string().contains("debug/endue-desk"), "{why}");
    }
}
