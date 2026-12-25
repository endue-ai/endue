//! A part of the screen, and a short film of it (ADR 0900): what a screenshot of a region and a
//! screen recording ask of the system.

use std::path::PathBuf;

use super::{Shot, check_shot};
use crate::{Error, ErrorCode};

/// The longest a recording runs, in seconds.
pub const MAX_SECONDS: u8 = 15;

/// A part of the screen in whole screen points; a display left of or above the main one has points
/// below zero.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// A recording of the main display, or of a part of the screen, without sound.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Film {
    /// A new `.mov` file at an absolute path.
    pub to: PathBuf,
    /// 1 to [`MAX_SECONDS`].
    pub seconds: u8,
    pub area: Option<Area>,
}

/// The checks every system makes on a recording before it starts.
pub(crate) fn check_film(film: &Film) -> Result<(), Error> {
    let refused = |why: String| Err(Error::new(ErrorCode::InvalidParams, why));
    if !(1..=MAX_SECONDS).contains(&film.seconds) {
        return refused(format!("a recording runs for 1 to {MAX_SECONDS} seconds"));
    }
    if film
        .to
        .extension()
        .is_none_or(|end| !end.eq_ignore_ascii_case("mov"))
    {
        return refused("a recording is a .mov file".to_owned());
    }
    check_area(film.area)?;
    check_shot(&Shot::File(film.to.clone()))
}

/// Whether there is anything in `area`.
pub(crate) fn check_area(area: Option<Area>) -> Result<(), Error> {
    if area.is_some_and(|area| area.width == 0 || area.height == 0) {
        let empty = "the part of the screen is empty";
        return Err(Error::new(ErrorCode::InvalidParams, empty));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::system::Act;

    #[test]
    fn a_recording_that_cannot_be_written_is_refused_before_anything_runs() {
        let area = Area {
            x: -1200,
            y: 40,
            width: 300,
            height: 200,
        };
        let film = |to: &str, seconds, area| Film {
            to: to.into(),
            seconds,
            area,
        };
        let check = |film| Act::Record(film).check().map_err(|failed| failed.code);
        for (seconds, area) in [(1, None), (MAX_SECONDS, Some(area))] {
            assert_eq!(check(film("/tmp/녹화 1.MOV", seconds, area)), Ok(()));
        }
        for odd in [
            film("/tmp/a.mov", 0, None),
            film("/tmp/a.mov", MAX_SECONDS + 1, None),
            film("/tmp/a.png", 5, None),
            film("/tmp/mov", 5, None),
            film("a.mov", 5, None),
            film("/tmp/a.mov", 5, Some(Area { width: 0, ..area })),
            film("/tmp/a.mov", 5, Some(Area { height: 0, ..area })),
        ] {
            let said = format!("{odd:?}");
            assert_eq!(check(odd), Err(ErrorCode::InvalidParams), "{said}");
        }
    }
}
