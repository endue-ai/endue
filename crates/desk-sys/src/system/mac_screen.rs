//! macOS's `screencapture` (ADR 0465, ADR 0900): its arguments for a picture of the screen or of a
//! part of it and for a short recording, and the recording's run. It stops recording at the first
//! byte or at the end of its input, which for a program with no input is at once, so it gets one
//! that stays open while it records.

use std::io;
use std::process::{Child, Command, Output, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use super::{Area, Film, Shot};
use crate::{Error, ErrorCode};

pub(super) const SCREENCAPTURE: &str = "/usr/sbin/screencapture";
/// How much longer than its time a recording may take to start and to write its file.
const LATE: Duration = Duration::from_secs(10);
/// How long it may take to end once its input has.
const ENDS: Duration = Duration::from_secs(5);
/// How often a recording is looked at.
const AGAIN: Duration = Duration::from_millis(50);

/// `screencapture`'s arguments for a picture, without its sound.
pub(super) fn picture(area: Option<Area>, to: &Shot) -> Vec<String> {
    let mut args = vec!["-x".to_owned()];
    args.extend(area.map(rectangle));
    match to {
        Shot::Clipboard => args.push("-c".to_owned()),
        Shot::File(path) => args.extend([
            "-t".to_owned(),
            "png".to_owned(),
            path.to_string_lossy().into_owned(),
        ]),
    }
    args
}

/// `screencapture`'s arguments for a recording, with the pointer in it and without sound.
pub(super) fn recording(film: &Film) -> Vec<String> {
    let mut args: Vec<String> = ["-x", "-C", "-v"].map(str::to_owned).into();
    args.push(format!("-V{}", film.seconds));
    args.extend(film.area.map(rectangle));
    args.push(film.to.to_string_lossy().into_owned());
    args
}

/// `-Rx,y,width,height`, in screen points.
fn rectangle(area: Area) -> String {
    format!("-R{},{},{},{}", area.x, area.y, area.width, area.height)
}

/// Record `film`, and answer once its file is written.
pub(super) fn record(film: &Film) -> Result<(), Error> {
    let failed = |why: &dyn std::fmt::Display| {
        Error::new(ErrorCode::IoError, format!("{SCREENCAPTURE}: {why}"))
    };
    let most = Duration::from_secs(u64::from(film.seconds)) + LATE;
    let output =
        run(SCREENCAPTURE, &recording(film), most, ENDS).map_err(|stopped| failed(&stopped))?;
    if !output.status.success() {
        return Err(failed(&String::from_utf8_lossy(&output.stderr).trim()));
    }
    // It ends well without the permission to record the screen, and writes nothing.
    if !film.to.exists() {
        let why = "nothing was recorded: allow endue under System Settings > Privacy & Security > \
                   Screen Recording";
        return Err(Error::new(ErrorCode::PermissionDenied, why));
    }
    Ok(())
}

/// Run `program` with an input that nothing is written to. It ends by itself; one that has not after
/// `most` has its input ended, and is killed when that does not end it in `ends`.
fn run(program: &str, args: &[String], most: Duration, ends: Duration) -> io::Result<Output> {
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()?;
    let input = child.stdin.take();
    let ended = ends_within(&mut child, most)?;
    drop(input);
    if !ended && !ends_within(&mut child, ends)? {
        child.kill()?;
    }
    child.wait_with_output()
}

/// Whether `child` ends within `most`.
fn ends_within(child: &mut Child, most: Duration) -> io::Result<bool> {
    let until = Instant::now() + most;
    while child.try_wait()?.is_none() {
        if Instant::now() >= until {
            return Ok(false);
        }
        thread::sleep(AGAIN);
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    const AREA: Area = Area {
        x: -1200,
        y: 40,
        width: 300,
        height: 200,
    };

    #[test]
    fn a_region_and_a_recording_name_their_part_of_the_screen() {
        let region = picture(Some(AREA), &Shot::Clipboard);
        assert_eq!(region, ["-x", "-R-1200,40,300,200", "-c"]);
        let film = |area| Film {
            to: "/tmp/녹화 1.mov".into(),
            seconds: 15,
            area,
        };
        let all = recording(&film(None));
        assert_eq!(all, ["-x", "-C", "-v", "-V15", "/tmp/녹화 1.mov"]);
        let part = recording(&film(Some(AREA)));
        assert_eq!(part[4], "-R-1200,40,300,200");
    }

    /// What `script` prints on its error output, run as a recording is, and how long it took.
    #[cfg(unix)]
    fn runs(script: &str, most: u64) -> (Output, Duration) {
        let args = ["-c".to_owned(), script.to_owned()];
        let start = Instant::now();
        let (most, ends) = (Duration::from_millis(most), Duration::from_millis(300));
        let output = run("/bin/sh", &args, most, ends).unwrap();
        (output, start.elapsed())
    }

    #[cfg(unix)]
    #[test]
    fn a_recording_is_not_ended_by_an_input_that_has_nothing() {
        // It stops at the end of its input, as `screencapture` does, or once its time is over.
        let (output, took) = runs("read -r line; echo stopped >&2", 400);
        assert!(
            took >= Duration::from_millis(400),
            "it was left to record: {took:?}"
        );
        assert!(output.status.success());
        assert_eq!(output.stderr, b"stopped\n");
    }

    #[cfg(unix)]
    #[test]
    fn a_recording_that_ends_by_itself_is_not_waited_for_and_one_that_hangs_is_killed() {
        let (output, took) = runs("sleep 0.2; exit 3", 20_000);
        assert_eq!(output.status.code(), Some(3));
        assert!(took >= Duration::from_millis(200) && took < Duration::from_secs(10));
        let (output, took) = runs("exec sleep 30", 200);
        assert!(!output.status.success());
        assert!(took < Duration::from_secs(20), "{took:?}");
        let nothing = run("/nowhere/screencapture", &[], ENDS, ENDS);
        assert_eq!(nothing.unwrap_err().kind(), io::ErrorKind::NotFound);
    }
}
