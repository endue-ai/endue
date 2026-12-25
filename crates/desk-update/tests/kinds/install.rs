//! The kinds of what can go wrong as a build takes the desk's place.

use std::fs;
use std::path::Path;

use desk_update::install::{Elevate, Layout, PackageInstaller, Refusal, Relaunch, Step, install};
use desk_update::stage::Stage;
use desk_update::{Installer, UpdateError, Updater};

use super::support::bundle::{Entry, ID, app_tar_gz, chosen, info_plist, installed, tar_gz};
use super::support::prompt::{Declines, Never, writes_anyway};
use super::support::{Key, Origin, config, dir, shared};
use super::{CANARY, failure};

/// An administrator's step that fails.
struct Fails;

impl Elevate for Fails {
    fn run(&self, _: &Step) -> Result<(), Refusal> {
        Err(Refusal::Failed("it is busy".to_owned()))
    }
}

#[test]
fn what_is_no_package_for_this_desk_is_the_package() {
    let root = dir("kinds-packages");
    let app = installed(&root.join("Applications"), "endue-desk", "0.5.0");
    let app = Layout::App { app };
    let deb = Layout::Deb { exe: "/d".into() };
    let image = Layout::AppImage {
        file: root.join("d.AppImage"),
    };
    let nsis = Layout::Nsis {
        exe: root.join("d.exe"),
    };
    let msi = Layout::Msi {
        exe: root.join("d.exe"),
    };
    let whole = app_tar_gz("endue-desk", ID, "0.6.0");
    let half = whole[..whole.len() * 2 / 3].to_vec();
    let other = app_tar_gz("endue-desk", "ai.other.app", "x");
    let only = |path: &str, text: String| tar_gz(&[Entry(path, text.into_bytes(), 0o644)]);
    let plist = "endue Desk.app/Contents/Info.plist";
    let no_program = only(plist, info_plist("endue-desk", ID));
    let no_plist = only("endue Desk.app/README", String::new());
    // Paths without a name to write beside.
    let nameless = root.join("Applications/..");
    let no_app = Layout::App {
        app: nameless.clone(),
    };
    let no_image = Layout::AppImage { file: nameless };
    let cases: [(&Layout, Vec<u8>, &str); 12] = [
        (&app, b"a zip".to_vec(), "is not an .app.tar.gz"),
        (&app, half, "the update did not unpack: "),
        (&app, other, "not this desk (ai.endue.desktop)"),
        (&app, no_program, "the update's app has no executable"),
        (&app, no_plist, "the update's app has no Info.plist ("),
        (&no_app, whole, "Applications/.. is not an app"),
        (&no_image, b"\x7fELF".to_vec(), ".. is not an AppImage"),
        (&app, tar_gz(&[]), "the update holds no app"),
        (&image, b"#!/bin/sh".to_vec(), "is not an AppImage"),
        (&deb, b"\x7fELF".to_vec(), "is not a .deb"),
        (&nsis, b"PK".to_vec(), "is not an NSIS installer"),
        (&msi, b"MZ".to_vec(), "is not an MSI"),
    ];
    for (layout, bytes, says) in cases {
        let next = chosen("0.6.0", "target", "d", &bytes);
        let refused = install(layout, &next, &bytes, &root, &Never);
        is!(refused.unwrap_err(), Package, says);
    }
    let _ = fs::remove_dir_all(root);
}

#[test]
fn a_prompt_that_is_cancelled_or_fails_is_a_refusal() {
    let root = dir("kinds-refused");
    let layout = Layout::Deb { exe: "/d".into() };
    let bytes = b"!<arch>\ndebian-binary 2.0\n";
    let next = chosen("0.6.0", "linux-x86_64-deb", "d.deb", bytes);
    let declined = install(&layout, &next, bytes, &root, &Declines::default());
    let says = "the administrator prompt to install the package was cancelled";
    is!(declined.unwrap_err(), Refused, says);
    let failed = install(&layout, &next, bytes, &root, &Fails);
    let says = "the package was not installed (it is busy)";
    is!(failed.unwrap_err(), Refused, says);

    // The folder the package is kept in is a file.
    let scratch = root.join("file");
    fs::write(&scratch, b"").unwrap();
    let full = install(&layout, &next, bytes, &scratch, &Never);
    is!(full.unwrap_err(), Disk, "endue could not write to ");
    let _ = fs::remove_dir_all(root);
}

#[cfg(unix)]
#[test]
fn a_place_the_desk_may_not_write_is_a_refusal() {
    use std::os::unix::fs::PermissionsExt;
    let root = dir("kinds-read-only");
    fs::create_dir_all(&root).unwrap();
    let mode = |mode| fs::set_permissions(&root, fs::Permissions::from_mode(mode)).unwrap();
    let layout = Layout::AppImage {
        file: root.join("d.AppImage"),
    };
    let bytes = b"\x7fELF 0.6.0";
    let next = chosen("0.6.0", "linux-x86_64-appimage", "d", bytes);
    // An app there is swapped in by an administrator's step, kept in a folder of its own.
    let app = installed(&root, "endue-desk", "0.5.0");
    let swap = Layout::App { app };
    let archive = app_tar_gz("endue-desk", ID, "0.6.0");
    let build = chosen("0.6.0", "darwin-aarch64-app", "d.app.tar.gz", &archive);
    let scratch = dir("kinds-read-only-updates");
    let by = |prompt: &dyn Elevate| install(&swap, &build, &archive, &scratch, prompt);
    mode(0o555);
    let refused = (!writes_anyway(&root)).then(|| {
        let image = install(&layout, &next, bytes, Path::new("unused"), &Never);
        (image, by(&Declines::default()), by(&Fails))
    });
    mode(0o755);
    let _ = fs::remove_dir_all(&root);
    let _ = fs::remove_dir_all(&scratch);
    let Some((image, declined, failed)) = refused else {
        eprintln!("skipped: this user writes to read-only folders (root)");
        return;
    };
    let says = ". To update by hand, download https://";
    is!(image.unwrap_err(), Refused, says);
    let says = "the administrator prompt to replace ";
    is!(declined.unwrap_err(), Refused, says);
    let says = "the administrator's step did not replace ";
    is!(failed.unwrap_err(), Refused, says);
}

#[test]
fn what_comes_after_the_install_has_a_kind_too() {
    let (key, origin) = (Key::new(), shared(Origin::default()));
    let updates = dir("kinds-restart");
    let exe = updates.join("endue-desk.exe");
    // A desk that cannot quit for its update, and then one that starts again.
    let restart = |_: Relaunch| Err(UpdateError::Restart("the desk did not quit".to_owned()));
    let layout = Layout::Nsis { exe };
    let installer = PackageInstaller::new(layout, &updates, shared(Never), Box::new(restart));
    let installer = shared(installer);
    let setup = b"MZ setup".to_vec();
    let target = "windows-x86_64-nsis";
    let next = chosen("0.6.0", target, "d.exe", &setup);
    let stuck = Installer::install(&*installer, &next, &setup);
    is!(stuck.unwrap_err(), Restart, "the desk did not quit");

    Stage::open(&updates).unwrap().put(&next, &setup).unwrap();
    for (note, says) in [
        ("declined", "the administrator prompt to run the installer"),
        ("failed 1603", "the installer exited 1603"),
        ("not-run no", "the installer did not run (no)"),
    ] {
        fs::write(updates.join("0.6.0/install.outcome"), note).unwrap();
        let config = config(&updates, &key, "0.5.0");
        let again = Updater::new(config, origin.clone(), installer.clone(), CANARY);
        is!(failure(again.unwrap().status()), Refused, says);
    }
    let _ = fs::remove_dir_all(updates);
}
