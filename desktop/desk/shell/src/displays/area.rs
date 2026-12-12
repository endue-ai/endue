//! Work areas as rectangles, apart from any OS: a display clipped to the part the desktop leaves
//! for windows, and X11's `_NET_WORKAREA` read for one desktop. Only Linux clips and reads them
//! (`displays.rs`), so elsewhere they are built for the tests alone.

/// A work area in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorkArea {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[cfg(any(target_os = "linux", test))]
impl WorkArea {
    fn right(self) -> i64 {
        i64::from(self.x) + i64::from(self.width)
    }

    fn bottom(self) -> i64 {
        i64::from(self.y) + i64::from(self.height)
    }
}

/// The part of `display` inside `desktop`'s work area; the whole display when they do not meet.
/// X11 gives one work area for all displays together, so each display takes its own share of it.
#[cfg(any(target_os = "linux", test))]
pub fn clip(display: WorkArea, desktop: WorkArea) -> WorkArea {
    let left = display.x.max(desktop.x);
    let top = display.y.max(desktop.y);
    let right = display.right().min(desktop.right());
    let bottom = display.bottom().min(desktop.bottom());
    let width = u32::try_from(right - i64::from(left)).unwrap_or(0);
    let height = u32::try_from(bottom - i64::from(top)).unwrap_or(0);
    if width == 0 || height == 0 {
        return display;
    }
    WorkArea {
        x: left,
        y: top,
        width,
        height,
    }
}

/// Desktop `current`'s area in `_NET_WORKAREA`, four cardinals (x, y, width, height) per desktop.
#[cfg(any(target_os = "linux", test))]
pub fn net_workarea(values: &[u32], current: usize) -> Option<WorkArea> {
    let start = current.checked_mul(4)?;
    let [x, y, width, height] = *values.get(start..start.checked_add(4)?)? else {
        return None;
    };
    if width == 0 || height == 0 {
        return None;
    }
    Some(WorkArea {
        x: i32::try_from(x).ok()?,
        y: i32::try_from(y).ok()?,
        width,
        height,
    })
}

#[cfg(test)]
mod tests {
    use super::{WorkArea, clip, net_workarea};

    const fn area(x: i32, y: i32, width: u32, height: u32) -> WorkArea {
        WorkArea {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn a_display_is_clipped_to_the_desktops_work_area() {
        // Two 1920x1080 displays side by side, a 32 px panel along the top of both.
        let desktop = area(0, 32, 3840, 1048);
        assert_eq!(
            clip(area(0, 0, 1920, 1080), desktop),
            area(0, 32, 1920, 1048)
        );
        assert_eq!(
            clip(area(1920, 0, 1920, 1080), desktop),
            area(1920, 32, 1920, 1048)
        );
        // A dock on the left of the first display only.
        let desktop = area(64, 0, 3776, 1080);
        assert_eq!(
            clip(area(0, 0, 1920, 1080), desktop),
            area(64, 0, 1856, 1080)
        );
    }

    #[test]
    fn a_work_area_that_misses_the_display_leaves_it_whole() {
        let display = area(-1920, 0, 1920, 1080);
        assert_eq!(clip(display, area(0, 0, 1920, 1080)), display);
        assert_eq!(clip(display, area(-1920, 0, 0, 0)), display);
    }

    #[test]
    fn net_workarea_is_read_for_the_current_desktop() {
        let values = [0, 32, 1920, 1048, 0, 0, 1920, 1080];
        assert_eq!(net_workarea(&values, 0), Some(area(0, 32, 1920, 1048)));
        assert_eq!(net_workarea(&values, 1), Some(area(0, 0, 1920, 1080)));
        assert_eq!(net_workarea(&values, 2), None);
        assert_eq!(net_workarea(&[0, 0, 0, 0], 0), None);
        assert_eq!(net_workarea(&[1, 2, 3], 0), None);
        assert_eq!(net_workarea(&values, usize::MAX), None);
    }
}
