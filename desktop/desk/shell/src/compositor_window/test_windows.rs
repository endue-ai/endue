//! The app windows of the drawing tests: small ones side by side, at places a test can name. As the
//! desk opens them, one lies over the other.

use desk_wm::edits::Edit;
use desk_wm::interact::Geometry;

/// `apps` (id and title; at most two), each in a window of 381 × 261: at 104,190, then at 497,190.
pub fn side_by_side(apps: &[(&str, &str)]) -> Vec<Edit> {
    let place = |((id, title), x): (&(&str, &str), f64)| {
        let geometry = Geometry {
            id: id.to_string(),
            x,
            y: 190.0,
            w: 381.0,
            h: 261.0,
            floating: None,
            fill: None,
            restore: None,
        };
        let adopt = Edit::Adopt {
            id: id.to_string(),
            title: title.to_string(),
            window: None,
        };
        [adopt, Edit::SetGeometry { geometry }]
    };
    apps.iter().zip([104.0, 497.0]).flat_map(place).collect()
}
