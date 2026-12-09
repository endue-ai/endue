//! Where app windows go when no profile places them (ADR 0040): each into its own slot, given when
//! the runtime hands its surface over and kept while it stays mounted. A slot's place never depends
//! on the other windows, so a window never moves or resizes because another one arrived, moved or
//! closed. A slot is a place for the window's top left in the free area of the app as it was when
//! the window arrived (#158): each next one a step down and right, every third back at the area's
//! top, every sixth back at its left, no two of eighteen the same. The nineteenth starts over. A
//! window opens as large as its manifest asks (`hints.rs`) or as `PAGE`, inside the area with the
//! room for the steps left over, so none reaches past the side bars or under the dock.

use crate::coordinates::ORIGIN;
use crate::geometry::{FREE, MIN};
use crate::hints::WindowHints;
use crate::types::{Adopted, Placement, Rect, Size, Tab};

/// The arranged grid's default gap.
pub const GAP: f64 = 12.0;
/// How far each next window steps down and right, where the area has the room; also the arranged
/// cascade's step.
pub const CASCADE: f64 = 32.0;
/// The page an app's window opens with when its manifest asks for no size: room for a list beside
/// what it lists.
pub const PAGE: Size = Size { w: 960.0, h: 640.0 };
/// How many places the slots step through across the area, and down it.
const ACROSS: usize = 6;
const DOWN: usize = 3;

/// How far one of `count` places lies from the next along `length`, for a window `size` long: at
/// most `CASCADE`, at most an eighth of the length in all, and no window that fits ends outside.
fn step(length: f64, size: f64, count: usize) -> f64 {
    let left = if size < length { length - size } else { length };
    let room = left.min(length / 8.0);
    CASCADE.min((room / (count - 1) as f64).floor())
}

/// The largest a window opens in `area`: all of it but the room for the steps.
pub fn slot_size(area: Rect) -> Size {
    Size {
        w: area.w - step(area.w, 0.0, ACROSS) * (ACROSS - 1) as f64,
        h: area.h - step(area.h, 0.0, DOWN) * (DOWN - 1) as f64,
    }
}

/// Slot `n` (from 0) in `area`, for a window of `size`.
pub fn slot_place(n: usize, area: Rect, size: Size) -> Rect {
    let across = (n % ACROSS) as f64;
    let down = ((n % DOWN + n / ACROSS) % DOWN) as f64;
    Rect::new(
        area.x + across * step(area.w, size.w, ACROSS),
        area.y + down * step(area.h, size.h, DOWN),
        size.w,
        size.h,
    )
}

/// The rect of slot `n` in the reference frame's free area, for an app that asks for no size.
pub fn slot_rect(n: usize) -> Rect {
    slot_rect_in(n, FREE)
}

/// The rect of slot `n` in `area`, for an app that asks for no size.
pub fn slot_rect_in(n: usize, area: Rect) -> Rect {
    WindowHints::default().first(n, area, MIN)
}

/// The first slot none of `taken` holds.
pub fn free_slot(taken: impl IntoIterator<Item = usize>) -> usize {
    let held: std::collections::BTreeSet<usize> = taken.into_iter().collect();
    (0..).find(|n| !held.contains(n)).unwrap_or(0)
}

/// The windows of app surfaces no layout places (`autoPlacements`), each in its slot: its own,
/// or its place in `adopted`, in the free area it arrived in. A normal window, at its slot on
/// screen as the canvas was when it arrived, as large as its manifest asks (`hints.rs`). `skip`
/// names the apps that have a window elsewhere: placed by the desktop's layout, in the drawer or on
/// another desktop (the desk state decides, #79).
pub fn slot_windows(adopted: &[Adopted], skip: impl Fn(&str) -> bool) -> Vec<Placement> {
    adopted
        .iter()
        .enumerate()
        .filter(|(_, a)| !skip(&a.id))
        .map(|(i, a)| {
            let area = a.area.unwrap_or(FREE);
            let hints = a.hints.unwrap_or_default();
            let rect = hints.first(a.slot.unwrap_or(i), area, MIN);
            let at = a.at.unwrap_or(ORIGIN);
            let mut p = Placement::new(
                a.id.clone(),
                a.id.clone(),
                Rect::new(rect.x - at.x, rect.y - at.y, rect.w, rect.h),
            );
            p.tabs = Some(vec![Tab::new("p1", format!("app:{}", a.id))]);
            p
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_slots_step_down_and_right_and_every_third_starts_at_the_areas_top() {
        let corner = |n| (slot_rect(n).x - FREE.x, slot_rect(n).y - FREE.y);
        let first: Vec<_> = (0..7).map(corner).collect();
        assert_eq!(
            first,
            [
                (0.0, 0.0),
                (30.0, 32.0),
                (60.0, 64.0),
                (90.0, 0.0),
                (120.0, 32.0),
                (150.0, 64.0),
                (0.0, 32.0)
            ]
        );
        assert_eq!(slot_rect(18), slot_rect(0));
    }

    #[test]
    fn a_window_that_asks_for_no_size_opens_with_the_desks_page_where_the_area_has_the_room() {
        let wide = Rect::new(104.0, 72.0, 1392.0, 816.0);
        let r = slot_rect_in(0, wide);
        assert_eq!((r.w, r.h), (962.0, 678.0));
        // The app at 1024 × 500: the area but for the steps.
        let small = Rect::new(104.0, 72.0, 816.0, 316.0);
        let r = slot_rect_in(17, small);
        assert_eq!((r.w, r.h), (716.0, 278.0));
        assert_eq!((slot_size(small).w, slot_size(small).h), (r.w, r.h));
        assert!(r.right() <= small.right() && r.bottom() <= small.bottom());
    }

    #[test]
    fn in_an_area_too_small_for_the_minimum_the_windows_keep_it() {
        let area = Rect::new(104.0, 190.0, 250.0, 160.0);
        let r = slot_rect_in(5, area);
        assert_eq!((r.w, r.h), (MIN.w, MIN.h));
        assert!(r.right() <= area.right() && r.x >= area.x && r.y >= area.y);
    }

    #[test]
    fn a_skipped_app_keeps_the_others_slots_where_they_were() {
        let adopted = ["a", "b", "c"].map(|id| Adopted {
            id: id.into(),
            title: id.into(),
            slot: None,
            at: None,
            area: None,
            hints: None,
        });
        let windows = slot_windows(&adopted, |id| id == "b");
        let ids: Vec<&str> = windows.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, ["a", "c"]);
        assert_eq!(windows[1].rect(), slot_rect(2));
        assert_eq!(windows[1].tabs, Some(vec![Tab::new("p1", "app:c")]));
    }
}
