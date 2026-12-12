//! The keyboard input sources and the media keys on macOS (ADR 0660), through `osascript` in
//! JavaScript as `mac` and `mac_more` run theirs: a fixed program by its full path, a fixed script,
//! no shell. Text Input Sources (TIS) must run on a main thread, which osascript has and the desk's
//! bridge threads do not, so the scripts call it there. The only value that reaches a script is an
//! input source's id, as its own argument (`argv`), after it was checked against the list; a media
//! key is a fixed number in the script.

use std::process::Command;

use super::{Choice, Choices, Media, not_listed};
use crate::{Error, ErrorCode};

const OSASCRIPT: &str = "/usr/bin/osascript";

/// The enabled keyboard input sources the person can pick and the current one, as JSON.
const LIST: &str = r#"ObjC.import("Carbon");
function text(source, key) {
  const value = $.TISGetInputSourceProperty(source, key);
  return value ? ObjC.unwrap(ObjC.castRefToObject(value)) : null;
}
function run() {
  const all = ObjC.castRefToObject($.TISCreateInputSourceList($(), false));
  const sources = [];
  for (let i = 0; i < all.count; i++) {
    const source = all.objectAtIndex(i);
    const keyboard = text(source, $.kTISPropertyInputSourceCategory) === "TISCategoryKeyboardInputSource";
    if (keyboard && text(source, $.kTISPropertyInputSourceIsSelectCapable) === true) {
      sources.push({ id: text(source, $.kTISPropertyInputSourceID), name: text(source, $.kTISPropertyLocalizedName) });
    }
  }
  const current = text($.TISCopyCurrentKeyboardInputSource(), $.kTISPropertyInputSourceID);
  return JSON.stringify({ current, sources });
}"#;

/// Select the enabled input source whose id is the one argument.
const SELECT: &str = r#"ObjC.import("Carbon");
function run(argv) {
  const all = ObjC.castRefToObject($.TISCreateInputSourceList($(), false));
  for (let i = 0; i < all.count; i++) {
    const source = all.objectAtIndex(i);
    const id = $.TISGetInputSourceProperty(source, $.kTISPropertyInputSourceID);
    if (id && ObjC.unwrap(ObjC.castRefToObject(id)) === argv[0]) {
      const status = $.TISSelectInputSource(source);
      if (status !== 0) throw new Error("TISSelectInputSource " + status);
      return "selected";
    }
  }
  throw new Error("no enabled input source " + argv[0]);
}"#;

/// What a command is for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Op {
    ListInputSources,
    SelectInputSource(String),
    Media(Media),
}

/// The `NX_KEYTYPE_*` number a keyboard's media key sends: play, fast (next), rewind (previous).
pub fn key_number(key: Media) -> u32 {
    match key {
        Media::PlayPause => 16,
        Media::Next => 19,
        Media::Previous => 20,
    }
}

/// The script that presses and releases a media key: a system-defined event of subtype 8, posted
/// to the HID event tap, as the keyboard's own key is (the desk's Accessibility grant).
fn media_script(key: Media) -> String {
    format!(
        r#"ObjC.import("AppKit");
function run() {{
  for (const down of [true, false]) {{
    const data = ({key} << 16) | ((down ? 0xa : 0xb) << 8);
    const event = $.NSEvent.otherEventWithTypeLocationModifierFlagsTimestampWindowNumberContextSubtypeData1Data2(14, $.NSMakePoint(0, 0), down ? 0xa00 : 0xb00, 0, 0, $(), 8, data, -1);
    $.CGEventPost(0, event.performSelector("CGEvent"));
  }}
}}"#,
        key = key_number(key)
    )
}

/// The program and its arguments for `op`.
pub fn command(op: &Op) -> (&'static str, Vec<String>) {
    let script = |text: String| {
        vec![
            "-l".to_owned(),
            "JavaScript".to_owned(),
            "-e".to_owned(),
            text,
        ]
    };
    match op {
        Op::ListInputSources => (OSASCRIPT, script(LIST.to_owned())),
        Op::SelectInputSource(id) => {
            let mut args = script(SELECT.to_owned());
            args.extend(["--".to_owned(), id.clone()]);
            (OSASCRIPT, args)
        }
        Op::Media(key) => (OSASCRIPT, script(media_script(*key))),
    }
}

/// The list script's JSON; a source without an id or a name is left out.
pub fn parse_input_sources(text: &str) -> Result<Choices, Error> {
    let bad = || Error::new(ErrorCode::IoError, "osascript printed no input sources");
    let json: serde_json::Value = serde_json::from_str(text.trim()).map_err(|_| bad())?;
    let field = |value: &serde_json::Value, key| {
        value
            .get(key)
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
    };
    let list = json
        .get("sources")
        .and_then(|s| s.as_array())
        .ok_or_else(bad)?;
    let list = list
        .iter()
        .filter_map(|source| {
            Some(Choice {
                id: field(source, "id")?,
                name: field(source, "name")?,
            })
        })
        .collect();
    Ok(Choices {
        current: field(&json, "current"),
        list,
    })
}

/// Run `op` and answer what it printed; a failure is `io_error` with what it said.
fn done(op: &Op) -> Result<String, Error> {
    let (program, args) = command(op);
    let output = Command::new(program)
        .args(&args)
        .output()
        .map_err(|e| Error::new(ErrorCode::IoError, format!("{program}: {e}")))?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
    }
    let said = String::from_utf8_lossy(&output.stderr).trim().to_owned();
    Err(Error::new(ErrorCode::IoError, format!("{program}: {said}")))
}

pub(crate) fn input_sources() -> Result<Choices, Error> {
    parse_input_sources(&done(&Op::ListInputSources)?)
}

pub(crate) fn set_input_source(id: &str) -> Result<(), Error> {
    if !input_sources()?.has(id) {
        return not_listed("input sources", id);
    }
    done(&Op::SelectInputSource(id.to_owned())).map(drop)
}

pub(crate) fn media(key: Media) -> Result<(), Error> {
    done(&Op::Media(key)).map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_command_is_osascript_with_a_fixed_script() {
        for op in [
            Op::ListInputSources,
            Op::SelectInputSource("com.apple.keylayout.US".into()),
            Op::Media(Media::PlayPause),
        ] {
            let (program, args) = command(&op);
            assert_eq!(program, "/usr/bin/osascript");
            assert_eq!(args[..3], ["-l", "JavaScript", "-e"]);
        }
        // The id is an argument after the script, never inside it.
        let id = "x\"); $.doShellScript(\"rm";
        let (_, args) = command(&Op::SelectInputSource(id.into()));
        assert_eq!(args[3], SELECT);
        assert_eq!(args[4..], ["--", id]);
        let (_, args) = command(&Op::Media(Media::Next));
        assert!(args[3].contains("(19 << 16)"), "{}", args[3]);
        assert_eq!(
            [Media::PlayPause, Media::Next, Media::Previous].map(key_number),
            [16, 19, 20]
        );
    }

    #[test]
    fn the_input_sources_read_as_the_script_prints_them() {
        let printed = r#"{"current":"com.apple.inputmethod.Korean.2SetKorean","sources":[
          {"id":"com.apple.keylayout.ABC","name":"ABC"},
          {"id":"com.apple.inputmethod.Korean.2SetKorean","name":"2-Set Korean"},
          {"id":null,"name":"broken"}]}"#;
        let read = parse_input_sources(printed).unwrap();
        assert_eq!(
            read.current.as_deref(),
            Some("com.apple.inputmethod.Korean.2SetKorean")
        );
        assert_eq!(read.list.len(), 2);
        assert_eq!(read.list[0].name, "ABC");
        let none = parse_input_sources(r#"{"current":null,"sources":[]}"#).unwrap();
        assert_eq!(none, Choices::default());
        assert_eq!(
            parse_input_sources("execution error").map_err(|e| e.code),
            Err(ErrorCode::IoError)
        );
    }

    /// Reading changes nothing; it runs where there is a Mac.
    #[cfg(target_os = "macos")]
    #[test]
    fn this_mac_lists_its_input_sources_with_the_current_one() {
        let read = input_sources().unwrap();
        assert!(!read.list.is_empty());
        if let Some(current) = &read.current {
            assert!(read.has(current), "{read:?}");
        }
    }
}
