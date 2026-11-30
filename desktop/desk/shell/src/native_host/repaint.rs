//! Native apps draw again (#896, ADR 0415): the window's GPU device was lost, and the one made after
//! it holds no picture of theirs. Their processes have devices of their own and go on as they are:
//! each is told its surfaces' sizes again (`resize`), and its next frame is its picture. The
//! protocol has no message that asks for a frame alone, so an app that draws only for a size it did
//! not have shows its next picture when it next changes. One out of sight attaches nothing whatever
//! it is told, and paints as it shows (`show` asks it to), where the same holds.

use desk_surface::generated::CompositorMessage;
use serde_json::json;

use super::NativeHost;

impl NativeHost {
    /// Tell every live surface its size again.
    pub fn repaint(&self) {
        let sizes: Vec<_> = (self.inner().surfaces.iter())
            .filter(|(_, s)| !s.idle)
            .filter_map(|(surface, s)| Some((surface.clone(), s.size.clone()?)))
            .collect();
        for (surface, (size, scale)) in sizes {
            let resize =
                json!({ "type": "resize", "surface": surface, "size": size, "scale": scale });
            if let Ok(message) = serde_json::from_value::<CompositorMessage>(resize) {
                self.send(&message);
            }
        }
    }
}
