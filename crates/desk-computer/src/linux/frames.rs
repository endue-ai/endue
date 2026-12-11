//! Element frames in screen points on X11. GTK 4 answers AT-SPI's screen extents relative to its
//! window (it does not know where the window manager put it), so a frame would click the wrong
//! place. A top-level window whose AT-SPI frame sits at (0, 0) and has the size of one of its
//! app's X windows is moved there, and every element below it with it. Pure.

use crate::ax::{Element, Node};
use crate::{Point, Rect};

/// How far apart two sizes may be and still be the same window.
const SLACK: f64 = 2.0;

/// Where the window whose AT-SPI frame is `atspi` really is, when it is placed at the origin and
/// exactly one X window of its app has its size.
pub(crate) fn window_offset(atspi: Rect, x_windows: &[Rect]) -> Option<Point> {
    if atspi.x != 0.0 || atspi.y != 0.0 || !atspi.is_usable() {
        return None;
    }
    let mut same = x_windows.iter().filter(|x| {
        (x.width - atspi.width).abs() <= SLACK && (x.height - atspi.height).abs() <= SLACK
    });
    let found = same.next()?;
    if same.next().is_some() || (found.x == 0.0 && found.y == 0.0) {
        return None;
    }
    Some(found.origin())
}

pub(crate) fn shift(element: &mut Element, by: Point) {
    if let Some(frame) = &mut element.frame {
        frame.x += by.x;
        frame.y += by.y;
    }
}

/// Shift a node and everything below it.
pub(crate) fn shift_node(node: &mut Node, by: Point) {
    shift(&mut node.element, by);
    for child in &mut node.children {
        shift_node(child, by);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_relative_frame_moves_to_its_window() {
        let atspi = Rect::new(0.0, 0.0, 310.0, 232.0);
        let x = [
            Rect::new(485.0, 284.0, 310.0, 232.0),
            Rect::new(0.0, 0.0, 800.0, 600.0),
        ];
        assert_eq!(window_offset(atspi, &x), Some(Point::new(485.0, 284.0)));
        assert_eq!(
            window_offset(Rect::new(10.0, 0.0, 310.0, 232.0), &x),
            None,
            "already placed"
        );
        assert_eq!(
            window_offset(atspi, &[x[0], x[0]]),
            None,
            "two windows of that size"
        );
        assert_eq!(
            window_offset(atspi, &[Rect::new(0.0, 0.0, 310.0, 232.0)]),
            None
        );
        let mut node = Node::new(Element::new("AXWindow").frame(atspi)).with(vec![Node::new(
            Element::new("AXButton").frame(Rect::new(10.0, 20.0, 5.0, 5.0)),
        )]);
        shift_node(&mut node, Point::new(485.0, 284.0));
        assert_eq!(
            node.children[0].element.frame,
            Some(Rect::new(495.0, 304.0, 5.0, 5.0))
        );
    }
}
