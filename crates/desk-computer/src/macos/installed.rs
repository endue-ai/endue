//! The apps in the application folders (ADR 0899), with the name Finder shows in the person's
//! language and the bundle's own, so an app is found by either.

use std::path::{Path, PathBuf};

use objc2::rc::autoreleasepool;
use objc2_foundation::{NSBundle, NSFileManager, NSNumber, NSString, NSURL};

use crate::apps::{Installed, mac_app_folders};

/// How many folders deep an app may lie: `/Applications/Utilities/Terminal.app`.
const DEEP: usize = 2;
/// The most apps listed.
const MOST: usize = 2_000;

/// The bundles below `folder`, not looking inside one.
fn bundles(folder: &Path, deep: usize, found: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    for path in entries.flatten().map(|entry| entry.path()) {
        if found.len() >= MOST {
            return;
        }
        if path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("app"))
        {
            found.push(path);
        } else if deep > 1 && path.is_dir() {
            bundles(&path, deep - 1, found);
        }
    }
}

/// Whether the bundle's Info.plist says yes to `key`, as a boolean, a number or a text ("1").
fn says(bundle: &NSBundle, key: &str) -> bool {
    let Some(value) = bundle.objectForInfoDictionaryKey(&NSString::from_str(key)) else {
        return false;
    };
    match value.downcast::<NSNumber>() {
        Ok(number) => number.boolValue(),
        Err(value) => (value.downcast::<NSString>()).is_ok_and(|text| text.boolValue()),
    }
}

/// Whether opening the app shows nothing: it only works in the background, or it is one of the
/// system's own agents. An agent the person installed is an app of theirs in the menu bar.
fn is_helper(bundle: &NSBundle, path: &Path) -> bool {
    says(bundle, "LSBackgroundOnly") || (path.starts_with("/System") && says(bundle, "LSUIElement"))
}

fn describe(path: &Path) -> Option<Installed> {
    let text = NSString::from_str(&path.to_string_lossy());
    let bundle = NSBundle::bundleWithURL(&NSURL::fileURLWithPath(&text))?;
    let id = bundle.bundleIdentifier()?.to_string();
    let shown = NSFileManager::defaultManager().displayNameAtPath(&text);
    let shown = shown.to_string();
    let shown = shown.strip_suffix(".app").unwrap_or(&shown);
    let own = path.file_stem()?.to_string_lossy();
    let app = Installed::new(id, shown).also(own.into_owned());
    Some(app.helper(is_helper(&bundle, path)))
}

/// Every app in the application folders of the person whose home is `home`.
pub(super) fn installed(home: Option<&Path>) -> Vec<Installed> {
    let mut found = Vec::new();
    for folder in mac_app_folders(home) {
        // The system's own services lie flat in CoreServices, helpers among them: only its apps.
        let deep = if folder.ends_with("CoreServices") {
            1
        } else {
            DEEP
        };
        bundles(&folder, deep, &mut found);
    }
    autoreleasepool(|_| found.iter().filter_map(|path| describe(path)).collect())
}
