//! The native file picker. The front end sends `app:dialog|open` with the picker options from
//! `pickNativeFile` (`desktop/desk/src/native-files.ts`). The dialog starts on the event loop's thread,
//! as a sheet on the main window. The bridge call waits on its own thread while CEF keeps pumping.
//! The answer is `null`, one path, or a list of paths.
//! The same dialogs answer apps' `dialog.open` and `dialog.save` (#308) through [`ShellDialogs`],
//! which the shell gives the core (`save.rs` holds the save dialog and the bridge's side of both).

mod save;

pub use save::ShellDialogs;

use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::mpsc;
use std::time::Duration;

use desk_web::sender::Role;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::host::Desk;
use crate::pump::Pump;

/// What `open()` asks for (`OpenDialogOptions`, camelCase).
#[derive(Debug, Default, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Options {
    pub multiple: bool,
    pub directory: bool,
    pub title: Option<String>,
    pub default_path: Option<String>,
    pub filters: Vec<Filter>,
}

#[derive(Debug, Default, Deserialize, PartialEq)]
#[serde(default)]
pub struct Filter {
    pub name: String,
    pub extensions: Vec<String>,
}

/// The options of a call's `args` (`{ options }`); none at all are the defaults.
pub fn options(args: &Value) -> Result<Options, String> {
    match args.get("options") {
        None | Some(Value::Null) => Ok(Options::default()),
        Some(options) => serde_json::from_value(options.clone())
            .map_err(|why| format!("not dialog options: {why}")),
    }
}

/// What `open()` resolves to: `null` when the person cancelled, a path, or (with `multiple`) paths.
pub fn answer(picked: Option<Vec<PathBuf>>, multiple: bool) -> Value {
    let paths: Vec<String> = picked
        .unwrap_or_default()
        .iter()
        .map(|path| path.to_string_lossy().into_owned())
        .collect();
    match (multiple, paths.as_slice()) {
        (_, []) => Value::Null,
        (true, _) => json!(paths),
        (false, [first, ..]) => json!(first),
    }
}

type Picking = Pin<Box<dyn Future<Output = Option<Vec<PathBuf>>> + Send>>;

/// Show the dialog `args` asks for and wait for the person's choice.
pub fn open(desk: &Desk, args: &Value) -> Result<Value, String> {
    let options = options(args)?;
    let multiple = options.multiple;
    let picked = on_the_loop(&desk.pump, false, move |parent| start(options, parent));
    Ok(answer(picked.map_err(|why| why.to_string())?, multiple))
}

/// Why a dialog did not get to ask the person.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum NotShown {
    /// There is no main window to attach it to: the desk runs without one.
    NoWindow,
    /// The event loop did not start it in time.
    DidNotOpen,
}

impl std::fmt::Display for NotShown {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            NotShown::NoWindow => "the desk has no window to show a dialog over",
            NotShown::DidNotOpen => "the file dialog did not open",
        })
    }
}

/// Start a dialog on the event loop's thread, over the main window, and wait for its answer here.
/// With `window`, a desk without a main window shows none (rfd would run it modally on the loop).
pub(crate) fn on_the_loop<T: Send + 'static>(
    pump: &Pump,
    window: bool,
    start: impl FnOnce(Option<&winit::window::Window>) -> Pin<Box<dyn Future<Output = T> + Send>>
    + Send
    + 'static,
) -> Result<T, NotShown> {
    let (started, picking) = mpsc::channel();
    pump.run(move |shell, _| {
        let parent = shell
            .pane(Role::Main)
            .map(|pane| std::sync::Arc::clone(&pane.window));
        let picking = match (&parent, window) {
            (None, true) => None,
            _ => Some(start(parent.as_deref())),
        };
        let _ = started.send(picking);
    });
    let picking = (picking.recv_timeout(Duration::from_secs(10)))
        .map_err(|_| NotShown::DidNotOpen)?
        .ok_or(NotShown::NoWindow)?;
    Ok(pollster::block_on(picking))
}

/// Start the dialog `options` asks for, over `parent`. Call on the event loop's thread.
pub(crate) fn start(options: Options, parent: Option<&winit::window::Window>) -> Picking {
    let mut dialog = rfd::AsyncFileDialog::new();
    if let Some(parent) = parent {
        dialog = dialog.set_parent(parent);
    }
    if let Some(title) = &options.title {
        dialog = dialog.set_title(title);
    }
    if let Some(path) = &options.default_path {
        dialog = dialog.set_directory(path);
    }
    for filter in &options.filters {
        dialog = dialog.add_filter(&filter.name, &filter.extensions);
    }
    let paths =
        |handles: Vec<rfd::FileHandle>| handles.iter().map(|h| h.path().to_owned()).collect();
    match (options.directory, options.multiple) {
        (false, false) => {
            let picking = dialog.pick_file();
            Box::pin(async move { picking.await.map(|h| vec![h.path().to_owned()]) })
        }
        (false, true) => {
            let picking = dialog.pick_files();
            Box::pin(async move { picking.await.map(paths) })
        }
        (true, false) => {
            let picking = dialog.pick_folder();
            Box::pin(async move { picking.await.map(|h| vec![h.path().to_owned()]) })
        }
        (true, true) => {
            let picking = dialog.pick_folders();
            Box::pin(async move { picking.await.map(paths) })
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use serde_json::{Value, json};

    use super::{Filter, Options, answer, options};

    #[test]
    fn the_options_are_the_tauri_dialogs() {
        assert_eq!(options(&json!({})).unwrap(), Options::default());
        assert_eq!(
            options(&json!({ "options": null })).unwrap(),
            Options::default()
        );
        let picked = options(&json!({ "options": {
            "multiple": false, "directory": false, "title": "Open",
            "defaultPath": "/Users/person", "filters": [{ "name": "Markdown", "extensions": ["md"] }],
        }}))
        .unwrap();
        assert_eq!(picked.title.as_deref(), Some("Open"));
        assert_eq!(picked.default_path.as_deref(), Some("/Users/person"));
        assert_eq!(
            picked.filters,
            [Filter {
                name: "Markdown".into(),
                extensions: vec!["md".into()]
            }]
        );
        assert!(options(&json!({ "options": { "multiple": "yes" } })).is_err());
    }

    #[test]
    fn the_answer_is_null_a_path_or_paths() {
        let two = Some(vec![PathBuf::from("/a.md"), PathBuf::from("/b 한.md")]);
        assert_eq!(answer(None, false), Value::Null);
        assert_eq!(answer(Some(Vec::new()), true), Value::Null);
        assert_eq!(answer(two.clone(), false), json!("/a.md"));
        assert_eq!(answer(two, true), json!(["/a.md", "/b 한.md"]));
    }
}
