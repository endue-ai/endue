//! The microphone's input volume on macOS (ADR 0931), as `mac` runs the rest: `osascript` by its full
//! path with one fixed script. The only value that reaches it is a number at most 100. Which
//! microphone the system hears through is Core Audio's (`mac_audio`).

use std::process::Command;

use super::MAX_VOLUME;
use crate::{Error, ErrorCode};

const OSASCRIPT: &str = "/usr/bin/osascript";

/// The program and its arguments: set the input volume to `level`, or read the volumes.
pub fn command(level: Option<u8>) -> (&'static str, Vec<String>) {
    let script = match level {
        Some(level) => format!("set volume input volume {}", level.min(MAX_VOLUME)),
        None => "get volume settings".to_owned(),
    };
    (OSASCRIPT, vec!["-e".to_owned(), script])
}

/// The input volume in `get volume settings`: `output volume:50, input volume:75, …`. A microphone
/// without one (`missing value`: many USB microphones, or none at all) is `unsupported`.
pub fn parse(text: &str) -> Result<u8, Error> {
    text.trim()
        .split(", ")
        .find_map(|pair| pair.trim().strip_prefix("input volume:"))
        .and_then(|value| value.trim().parse::<u8>().ok())
        .map(|volume| volume.min(MAX_VOLUME))
        .ok_or_else(|| {
            let why = "this microphone has no input volume the system can read";
            Error::new(ErrorCode::Unsupported, why)
        })
}

fn done(level: Option<u8>) -> Result<String, Error> {
    let (program, args) = command(level);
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

pub(crate) fn input_volume() -> Result<u8, Error> {
    parse(&done(None)?)
}

/// Set the input volume. macOS takes the script and changes nothing on a microphone without one,
/// so that is asked first.
pub(crate) fn set_input_volume(level: u8) -> Result<(), Error> {
    input_volume()?;
    done(Some(level)).map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_level_is_the_only_value_in_the_script() {
        let (program, args) = command(Some(200));
        assert_eq!(program, "/usr/bin/osascript");
        assert_eq!(args, ["-e", "set volume input volume 100"]);
        assert_eq!(command(Some(0)).1[1], "set volume input volume 0");
        assert_eq!(command(None).1[1], "get volume settings");
    }

    #[test]
    fn the_input_volume_is_read_beside_the_output_and_a_microphone_without_one_is_unsupported() {
        let both = "output volume:30, input volume:75, alert volume:100, output muted:false\n";
        assert_eq!(parse(both), Ok(75));
        let silent = "output volume:30, input volume:0, alert volume:100, output muted:false";
        assert_eq!(parse(silent), Ok(0));
        // A display's speakers have no volume; the microphone's is still its own.
        let screen = "output volume:missing value, input volume:46, alert volume:100, output muted:missing value";
        assert_eq!(parse(screen), Ok(46));
        for none in [
            "output volume:30, input volume:missing value, alert volume:100, output muted:false",
            "",
        ] {
            assert_eq!(parse(none).map_err(|e| e.code), Err(ErrorCode::Unsupported));
        }
    }
}
