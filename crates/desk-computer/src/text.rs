//! Text read in a screenshot (ADR 0898): each line's words and where they are on the screen, so an
//! app that tells accessibility nothing can still be read, and clicked at a word.

use crate::Rect;

/// A line of text: its words, where it is in global points, and how sure the system is of them
/// (0 to 1).
#[derive(Debug, Clone, PartialEq)]
pub struct TextLine {
    pub text: String,
    pub frame: Rect,
    pub confidence: Option<f64>,
}

/// Where a box lies in `bounds`: `x`, `y`, `width` and `height` are shares of the picture's sides,
/// `y` counted up from its bottom, as macOS measures.
pub fn from_bottom(bounds: Rect, x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect::new(
        bounds.x + x * bounds.width,
        bounds.y + (1.0 - y - height) * bounds.height,
        width * bounds.width,
        height * bounds.height,
    )
}

/// `lines` as they are read: from the top down, and from the left where they share a row. Lines
/// with no words are left out.
pub fn in_order(mut lines: Vec<TextLine>) -> Vec<TextLine> {
    lines.retain(|line| !line.text.trim().is_empty());
    lines.sort_by(|a, b| a.frame.y.total_cmp(&b.frame.y));
    let mut read: Vec<TextLine> = Vec::with_capacity(lines.len());
    let mut row: Vec<TextLine> = Vec::new();
    let mut take = |row: &mut Vec<TextLine>| {
        row.sort_by(|a, b| a.frame.x.total_cmp(&b.frame.x));
        read.append(row);
    };
    for line in lines {
        let same = row.first().is_some_and(|first| {
            // Half a line lower is the next row.
            line.frame.y - first.frame.y < first.frame.height.min(line.frame.height) / 2.0
        });
        if !same {
            take(&mut row);
        }
        row.push(line);
    }
    take(&mut row);
    read
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, x: f64, y: f64) -> TextLine {
        TextLine {
            text: text.to_owned(),
            frame: Rect::new(x, y, 50.0, 20.0),
            confidence: None,
        }
    }

    #[test]
    fn a_box_measured_from_the_bottom_is_a_frame_on_the_screen() {
        let bounds = Rect::new(-1000.0, 100.0, 1000.0, 500.0);
        let frame = from_bottom(bounds, 0.1, 0.8, 0.2, 0.1);
        assert_eq!(frame.x, -900.0);
        assert!((frame.y - 150.0).abs() < 1e-9, "{frame}");
        assert!((frame.height - 50.0).abs() < 1e-9);
    }

    #[test]
    fn lines_are_read_down_and_across() {
        let lines = vec![
            line("셋", 0.0, 60.0),
            line("둘", 200.0, 12.0),
            line(" ", 0.0, 0.0),
            line("하나", 0.0, 15.0),
            line("넷", 200.0, 62.0),
        ];
        let read: Vec<String> = in_order(lines).into_iter().map(|l| l.text).collect();
        assert_eq!(read, ["하나", "둘", "셋", "넷"]);
        assert!(in_order(Vec::new()).is_empty());
    }
}
