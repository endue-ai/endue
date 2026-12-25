//! The whole app: its folder, Eris's voice helper, the built page and the link to the repository's
//! apps, made in a folder of its own and put in place at the end.

use std::error::Error;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::{fs, process};

use crate::layout::{Parts, Product, copy_dir, lay_out};
use crate::publish::publish;

/// Assemble the app the arguments ask for, and say where it is.
pub fn assemble() -> Result<PathBuf, Box<dyn Error>> {
    let mut args = std::env::args().skip(1);
    let out = PathBuf::from(args.next().unwrap_or_else(|| "target/bundle".into()));
    let profile = args.next().unwrap_or_else(|| "debug".into());
    let shell = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let workspace = shell.join("../../..").canonicalize()?;
    let built = desk_env::CARGO_TARGET_DIR
        .get()
        .unwrap_or_else(|| workspace.join("target"))
        .join(profile);
    let product: Product = serde_json::from_str(include_str!("../../packager/packager.json"))?;
    let engine = cef_dll_sys::get_cef_dir().ok_or("CEF is not where cargo unpacked it")?;
    fs::create_dir_all(&out)?;
    let build = tempfile::Builder::new()
        .prefix(".endue-build-")
        .tempdir_in(&out)?;
    let app_name = format!("{}.app", product.product_name);
    let staged = build.path().join(&app_name);
    lay_out(
        &staged,
        &product,
        &Parts {
            program: built.join("endue-desk"),
            helper: built.join("endue-desk-helper"),
            engine,
            icon: shell.join("icons/icon.icns"),
        },
    )?;
    let resources = staged.join("Contents/Resources");
    let voice = process::Command::new("node")
        .arg(workspace.join("scripts/eris-voice/build.mjs"))
        .arg(&resources)
        .status()?;
    if !voice.success() {
        return Err("could not build the Eris voice helper".into());
    }
    let dist = workspace.join("desktop/desk/dist");
    if dist.join("index.html").is_file() {
        copy_dir(&dist, &resources.join("shell"))?;
    }
    // Resolve the live apps relative to the bundle's final location.
    let final_resources = out
        .canonicalize()?
        .join(&app_name)
        .join("Contents/Resources");
    let apps = workspace.join("apps");
    let common = final_resources
        .ancestors()
        .find(|ancestor| apps.starts_with(ancestor))
        .ok_or("cannot locate the apps relative to the app")?;
    let parents: PathBuf = final_resources
        .strip_prefix(common)?
        .components()
        .map(|_| "..")
        .collect();
    symlink(
        parents.join(apps.strip_prefix(common)?),
        resources.join("apps"),
    )?;
    let destination = out.join(app_name);
    publish(&out, &staged, &destination, &product.identifier)?;
    Ok(destination)
}
