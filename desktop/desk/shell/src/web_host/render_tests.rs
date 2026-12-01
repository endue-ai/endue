//! What a surface's paints report (#917, ADR 0431), without CEF.

use desk_bridge::LogLevel;
use desk_compositor::{AttachError, Attached};
use desk_surface::generated::{SurfaceAttach, SurfaceMessage};

use super::popup::Place;
use super::popup_room::Room;
use super::*;
use crate::reported;
use crate::web_host::view::View;

/// It is told nothing: no frame gets that far.
struct Unused;

impl SurfaceSink for Unused {
    fn attach(&self, _: &SurfaceAttach, _: Source<'_>) -> Result<Attached, AttachError> {
        unreachable!()
    }

    fn message(&self, _: SurfaceMessage) {}

    fn popup(&self, _: &str, _: Option<Place>) {}

    fn tooltip(&self, _: &str, _: &str) {}

    fn device(&self) -> (wgpu::Device, wgpu::Queue) {
        unreachable!()
    }
}

#[test]
fn a_frame_that_is_not_imported_is_in_the_log() {
    reported::start();
    // One surface's frames do not hold back what is said of another's.
    for surface in ["main.tests-not-imported", "main.tests-nor-this-one"] {
        let view = SharedView::new(View::new(surface, (4, 4), 1.0, false));
        let render = SurfaceRender::new(view.clone(), Arc::new(Unused), Room::none());
        // Painted without a texture, frame after frame, as a page whose GPU process is gone may be.
        let painted = AcceleratedPaintInfo::default();
        for _ in 0..120 {
            render.on_accelerated_paint(None, PaintElementType::VIEW, None, Some(&painted));
        }
        let said = reported::lines("web-host", surface);
        assert_eq!(said.len(), 3, "a few lines a minute: {said:?}");
        for line in said {
            assert_eq!(line.level, LogLevel::Warn);
            assert!(line.message.contains("did not import a frame"));
            assert!(line.message.contains("without a shared texture"));
            assert_eq!(line.fields.unwrap()["surface"], surface);
        }
        assert_eq!(view.lock().counts.import_errors, 120, "each is counted");
    }
}
