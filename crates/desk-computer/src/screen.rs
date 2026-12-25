//! What is on the screen: displays, windows and screenshots. Screenshots leave as PNG bytes with
//! their size in pixels, the area they cover in points and the scale between the two, so a caller
//! maps a pixel `(px, py)` back to the point `bounds.x + px / scale, bounds.y + py / scale`.

use crate::{Error, ErrorCode, Point, Rect, invalid};

/// One active display.
#[derive(Debug, Clone, PartialEq)]
pub struct Display {
    /// `CGDirectDisplayID` on macOS.
    pub id: u32,
    /// In global points.
    pub bounds: Rect,
    /// The part windows are placed in: `bounds` without the menu bar and the Dock.
    pub work: Rect,
    /// Pixels per point (2 on a Retina display).
    pub scale: f64,
    /// The main display holds the menu bar and the origin of global coordinates.
    pub main: bool,
    pub builtin: bool,
}

/// What to do to another app's window (ADR 0476).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum WindowAct {
    /// Move and size it to this frame, in global points.
    Frame(Rect),
    /// Put it in the Dock.
    Minimize,
    /// Bring it back from the Dock.
    Restore,
    /// Bring it in front of every other window, its app with it, as a click on it would; from the
    /// Dock first when it is minimised.
    Raise,
    /// Give it, or take it out of, its own full-screen space.
    FullScreen(bool),
    /// Close it, as its close button does: the app may ask to save first.
    Close,
}

impl WindowAct {
    /// The act in words: `move and size it to (0, 25) 720×875`, `minimise it`.
    pub fn describe(&self) -> String {
        match self {
            WindowAct::Frame(frame) => format!("move and size it to {frame}"),
            WindowAct::Minimize => "minimise it".to_owned(),
            WindowAct::Restore => "restore it".to_owned(),
            WindowAct::Raise => "bring it to the front".to_owned(),
            WindowAct::FullScreen(true) => "make it full screen".to_owned(),
            WindowAct::FullScreen(false) => "take it out of full screen".to_owned(),
            WindowAct::Close => "close it".to_owned(),
        }
    }
}

/// A named place in a display's work area.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Place {
    LeftHalf,
    RightHalf,
    TopHalf,
    BottomHalf,
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
    /// All of the work area.
    Fill,
    /// The middle of the work area, at `size` (clipped to the area).
    Centre,
}

impl Place {
    /// The frame this place is in `work`; `size` is the window's own, which only `Centre` keeps.
    pub fn frame(self, work: Rect, size: (f64, f64)) -> Rect {
        let (x, y, w, h) = (work.x, work.y, work.width, work.height);
        let (half_w, half_h) = (w / 2.0, h / 2.0);
        match self {
            Place::LeftHalf => Rect::new(x, y, half_w, h),
            Place::RightHalf => Rect::new(x + half_w, y, w - half_w, h),
            Place::TopHalf => Rect::new(x, y, w, half_h),
            Place::BottomHalf => Rect::new(x, y + half_h, w, h - half_h),
            Place::TopLeft => Rect::new(x, y, half_w, half_h),
            Place::TopRight => Rect::new(x + half_w, y, w - half_w, half_h),
            Place::BottomLeft => Rect::new(x, y + half_h, half_w, h - half_h),
            Place::BottomRight => Rect::new(x + half_w, y + half_h, w - half_w, h - half_h),
            Place::Fill => work,
            Place::Centre => {
                let (cw, ch) = (size.0.min(w), size.1.min(h));
                Rect::new(x + (w - cw) / 2.0, y + (h - ch) / 2.0, cw, ch)
            }
        }
    }
}

/// The display that holds most of `frame`, else the main one.
pub fn display_of(displays: &[Display], frame: Rect) -> Option<&Display> {
    displays
        .iter()
        .filter(|d| d.bounds.overlap(frame) > 0.0)
        .max_by(|a, b| a.bounds.overlap(frame).total_cmp(&b.bounds.overlap(frame)))
        .or_else(|| displays.iter().find(|d| d.main))
        .or(displays.first())
}

/// Which windows `windows` lists.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum WindowScope {
    /// Windows on screen now, front to back.
    #[default]
    OnScreen,
    /// Every window, minimized and other spaces' ones included.
    All,
}

/// The smallest window a person does anything in, in points (ADR 0790): the icon an app has in the menu
/// bar is less, and so is a hint.
const SMALLEST: (f64, f64) = (80.0, 60.0);

/// One window of any app, as the window server sees it.
#[derive(Debug, Clone, PartialEq)]
pub struct Window {
    /// `kCGWindowNumber` on macOS; what `Target::Window` takes.
    pub id: u32,
    /// The owner's process id.
    pub pid: i32,
    /// The owner's name.
    pub app: String,
    pub bundle_id: Option<String>,
    /// `None` without the Screen Recording permission, or when the window has none.
    pub title: Option<String>,
    pub bounds: Rect,
    /// 0 for normal windows; panels, menus, the Dock and the menu bar sit higher.
    pub layer: i32,
    pub on_screen: bool,
    /// 0 (transparent) to 1.
    pub alpha: f64,
}

impl Window {
    /// Whether it can be seen at `at`.
    pub fn shows(&self, at: Point) -> bool {
        self.alpha > 0.0 && self.bounds.contains(at)
    }

    /// Whether a person can do something in it: it is on the screen, seen and large enough.
    pub fn works(&self) -> bool {
        let size = self.bounds;
        let large = size.width >= SMALLEST.0 && size.height >= SMALLEST.1;
        self.on_screen && self.alpha > 0.0 && large
    }

    /// The first of `windows`, front to back, that can be seen at `at`.
    pub(crate) fn first_at(windows: Vec<Self>, at: Point) -> Option<Self> {
        windows.into_iter().find(|window| window.shows(at))
    }
}

/// What a screenshot shows.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Target {
    /// The display that holds the menu bar.
    MainDisplay,
    /// A display by its `Display::id`.
    Display(u32),
    /// One window by its `Window::id`, without what covers it.
    Window(u32),
    /// An area in global points, taken from the display it overlaps most.
    Region(Rect),
}

/// A screenshot request: the target, and at most how many pixels wide and high the image may be.
/// A bound keeps the aspect ratio and never enlarges.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Capture {
    pub target: Target,
    pub max_width: Option<u32>,
    pub max_height: Option<u32>,
}

impl Capture {
    /// At the display's full resolution.
    pub fn of(target: Target) -> Self {
        Self {
            target,
            max_width: None,
            max_height: None,
        }
    }

    /// At most `width` × `height` pixels.
    pub fn fit(mut self, width: u32, height: u32) -> Self {
        self.max_width = Some(width);
        self.max_height = Some(height);
        self
    }

    /// The size in pixels for an area of `points` at `scale`, within the bounds. `invalid_params`
    /// for an empty area or a zero bound.
    pub fn pixels(&self, points: Rect, scale: f64) -> Result<(u32, u32), Error> {
        if !points.is_usable() || !(scale.is_finite() && scale > 0.0) {
            return Err(invalid(format!("nothing to capture in {points}")));
        }
        if self.max_width == Some(0) || self.max_height == Some(0) {
            return Err(invalid(
                "a screenshot must be at least 1 pixel wide and high",
            ));
        }
        let (width, height) = (points.width * scale, points.height * scale);
        let mut ratio: f64 = 1.0;
        if let Some(max) = self.max_width {
            ratio = ratio.min(f64::from(max) / width);
        }
        if let Some(max) = self.max_height {
            ratio = ratio.min(f64::from(max) / height);
        }
        let side = |length: f64| (length * ratio).round().clamp(1.0, f64::from(u32::MAX)) as u32;
        Ok((side(width), side(height)))
    }
}

/// A screenshot as PNG.
#[derive(Debug, Clone, PartialEq)]
pub struct Screenshot {
    pub png: Vec<u8>,
    /// In pixels.
    pub width: u32,
    pub height: u32,
    /// Pixels per point in this image (after any `Capture` bound).
    pub scale: f64,
    /// The area it shows, in global points.
    pub bounds: Rect,
}

impl Screenshot {
    /// Encode straight RGBA pixels, `width * 4` bytes a row, top row first.
    pub fn from_rgba(width: u32, height: u32, rgba: &[u8], bounds: Rect) -> Result<Self, Error> {
        let png = encode_png(width, height, rgba)?;
        let scale = if bounds.width > 0.0 {
            f64::from(width) / bounds.width
        } else {
            1.0
        };
        Ok(Self {
            png,
            width,
            height,
            scale,
            bounds,
        })
    }

    /// One color over `bounds` at `scale`, for fakes and tests.
    pub fn solid(bounds: Rect, scale: f64, rgba: [u8; 4]) -> Result<Self, Error> {
        let (width, height) = Capture::of(Target::Region(bounds)).pixels(bounds, scale)?;
        let pixels = rgba.repeat(width as usize * height as usize);
        Self::from_rgba(width, height, &pixels, bounds)
    }
}

/// PNG bytes of straight (not premultiplied) RGBA pixels, `width * 4` bytes a row, top row first.
pub fn encode_png(width: u32, height: u32, rgba: &[u8]) -> Result<Vec<u8>, Error> {
    let expected = width as usize * height as usize * 4;
    if width == 0 || height == 0 || rgba.len() != expected {
        return Err(invalid(format!(
            "{} bytes are not {width}×{height} RGBA pixels",
            rgba.len()
        )));
    }
    let failed = |e: png::EncodingError| Error::new(ErrorCode::Internal, format!("PNG: {e}"));
    let mut bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut bytes, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().map_err(failed)?;
        writer.write_image_data(rgba).map_err(failed)?;
        writer.finish().map_err(failed)?;
    }
    Ok(bytes)
}

/// Turn premultiplied RGBA into straight RGBA in place; opaque pixels stay as they are.
pub fn unpremultiply(rgba: &mut [u8]) {
    for pixel in rgba.as_chunks_mut::<4>().0 {
        let alpha = u16::from(pixel[3]);
        if alpha != 0 && alpha != 255 {
            for channel in &mut pixel[..3] {
                *channel = ((u16::from(*channel) * 255 + alpha / 2) / alpha).min(255) as u8;
            }
        }
    }
}

#[cfg(test)]
mod places {
    use super::*;

    #[test]
    fn places_fill_the_work_area_on_any_display() {
        let main = Rect::new(0.0, 25.0, 1440.0, 800.0);
        assert_eq!(
            Place::LeftHalf.frame(main, (1.0, 1.0)),
            Rect::new(0.0, 25.0, 720.0, 800.0)
        );
        assert_eq!(
            Place::RightHalf.frame(main, (1.0, 1.0)),
            Rect::new(720.0, 25.0, 720.0, 800.0)
        );
        assert_eq!(
            Place::BottomHalf.frame(main, (1.0, 1.0)),
            Rect::new(0.0, 425.0, 1440.0, 400.0)
        );
        assert_eq!(
            Place::TopRight.frame(main, (1.0, 1.0)),
            Rect::new(720.0, 25.0, 720.0, 400.0)
        );
        assert_eq!(Place::Fill.frame(main, (1.0, 1.0)), main);
        assert_eq!(
            Place::Centre.frame(main, (400.0, 2000.0)),
            Rect::new(520.0, 25.0, 400.0, 800.0)
        );
        // A display to the left of and above the main one has negative coordinates.
        let left = Rect::new(-1920.0, -300.0, 1920.0, 1080.0);
        assert_eq!(
            Place::RightHalf.frame(left, (1.0, 1.0)),
            Rect::new(-960.0, -300.0, 960.0, 1080.0)
        );
        assert_eq!(
            Place::BottomLeft.frame(left, (1.0, 1.0)),
            Rect::new(-1920.0, 240.0, 960.0, 540.0)
        );
        let display = |id, bounds: Rect, main| Display {
            id,
            bounds,
            work: bounds,
            scale: 1.0,
            main,
            builtin: false,
        };
        let displays = [
            display(1, Rect::new(0.0, 0.0, 1440.0, 900.0), true),
            display(2, left, false),
        ];
        assert_eq!(
            display_of(&displays, Rect::new(-800.0, 0.0, 600.0, 400.0)).map(|d| d.id),
            Some(2)
        );
        assert_eq!(
            display_of(&displays, Rect::new(5000.0, 0.0, 10.0, 10.0)).map(|d| d.id),
            Some(1)
        );
    }
}
