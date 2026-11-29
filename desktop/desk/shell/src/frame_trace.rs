//! The frame trace the motion gate reads (#247, #258, ADR 0208): with `DESK_FRAME_TRACE=<file>` the
//! desk appends one JSON line per event, `{ t, e, f }`, `t` the milliseconds since the trace
//! opened. Events: `start` (the process, its pid and the wall clock), `move` and `button` (pointer
//! input heard), `report` (the desk's page published its desk), `attach` (a surface's paint copied:
//! how long it held the compositor's lock, `lockMs`, and then waited for its copy without it,
//! `waitMs`; ADR 0416), `win` (a scene laid out: each window's place and whether it is
//! drawn from its own page or from parts of the desk's, where each surface's texture is drawn, the
//! size of each picture, of the window and of the scene the desk's page laid out, and where the
//! system layer covers the windows), `frame` (a frame composed and shown or rendered unseen, its
//! parts timed, and the beat it was laid out on, `slot`), `gpu` (what frame `n` took the GPU,
//! `gpuMs`: some frames after it, where the adapter can time it; ADR 0417), `shown` and `refresh`
//! (when the display showed frame `n`, and when it refreshed, on a macOS screen alone:
//! `compositor_window/shown.rs`; ADR 0417 and 0418), `capture` (a frame read back to a file),
//! `stall` (a page that stopped painting), `faults` (how many errors the GPU has reported since the
//! start that were no one's answer, written when that changes), `device` (a lost device made again:
//! how many the desk has made, and how long this one took; ADR 0415), `shake` (the shake's phases,
//! `compositor_window/motion.rs`) and `sway` (the app window grown and shrunk on a sine, the same
//! file). Without the variable every call does nothing. The file is appended to, so a desk that
//! starts again (ADR 0202) writes on in the same file after a second `start`.

use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use desk_compositor::GpuTime;
use desk_compositor::input::Input;
use serde_json::{Value, json};

struct Trace {
    out: std::io::BufWriter<std::fs::File>,
    origin: Instant,
}

static TRACE: OnceLock<Option<Mutex<Trace>>> = OnceLock::new();

fn trace() -> Option<&'static Mutex<Trace>> {
    TRACE
        .get_or_init(|| {
            let path = std::env::var_os("DESK_FRAME_TRACE")?;
            let file = (std::fs::OpenOptions::new().create(true).append(true))
                .open(path)
                .ok()?;
            let trace = Mutex::new(Trace {
                out: std::io::BufWriter::new(file),
                origin: Instant::now(),
            });
            let wall = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default();
            write(
                &trace,
                "start",
                json!({ "pid": std::process::id(), "wallMs": wall.as_millis() as u64 }),
            );
            Some(trace)
        })
        .as_ref()
}

fn write(trace: &Mutex<Trace>, event: &str, fields: Value) {
    let Ok(mut trace) = trace.lock() else { return };
    let t = trace.origin.elapsed().as_secs_f64() * 1000.0;
    let _ = writeln!(trace.out, "{}", json!({ "t": t, "e": event, "f": fields }));
    let _ = trace.out.flush();
}

/// Whether a trace is being written.
pub fn on() -> bool {
    trace().is_some()
}

/// Now, as the trace counts it: milliseconds since it opened.
pub fn now() -> Option<f64> {
    at(Instant::now())
}

/// `when`, as the trace counts it; before it opened, 0.
pub fn at(when: Instant) -> Option<f64> {
    let trace = trace()?.lock().ok()?;
    Some((when.saturating_duration_since(trace.origin)).as_secs_f64() * 1000.0)
}

/// One event with its fields.
pub fn line(event: &str, fields: Value) {
    if let Some(trace) = trace() {
        write(trace, event, fields);
    }
}

/// Milliseconds since `since`.
pub fn ms(since: Instant) -> f64 {
    since.elapsed().as_secs_f64() * 1000.0
}

static SHAKING: AtomicBool = AtomicBool::new(false);

/// A shake runs (or ended): meanwhile the window hears no pointer of the OS's, so a hand on the
/// real mouse does not move what is measured.
pub fn set_shaking(on: bool) {
    SHAKING.store(on, Ordering::Relaxed);
}

/// Whether `input`, from the OS, is a pointer event a running shake keeps from the window.
pub fn masks(input: &Input) -> bool {
    let pointer = matches!(
        input,
        Input::PointerMoved { .. } | Input::PointerButton { .. } | Input::PointerLeft
    );
    pointer && SHAKING.load(Ordering::Relaxed)
}

/// A pointer event the window heard.
pub fn input(input: &Input) {
    if !on() {
        return;
    }
    match input {
        Input::PointerMoved { x, y } => line("move", json!({ "x": x, "y": y })),
        Input::PointerButton { pressed, .. } => line("button", json!({ "pressed": pressed })),
        _ => {}
    }
}

/// A surface's paint copied into its texture: the compositor was `locked`, and the copy `waited` for
/// after that.
pub fn attached(surface: &str, locked: Duration, waited: Duration, damage: usize, ok: bool) {
    if on() {
        let ms = |took: Duration| took.as_secs_f64() * 1000.0;
        line(
            "attach",
            json!({ "surface": surface, "lockMs": ms(locked), "waitMs": ms(waited),
                "damage": damage, "ok": ok }),
        );
    }
}

/// What frames took the GPU, each some frames after its own.
pub fn gpu(times: Vec<GpuTime>) {
    for GpuTime { frame, took } in times {
        line(
            "gpu",
            json!({ "n": frame, "gpuMs": took.as_secs_f64() * 1000.0 }),
        );
    }
}

/// The pictures a scene was laid out with (#258): each drawn surface's texture and the desk's page's,
/// and the window's size, in device pixels at `scale`; and where the system layer covers every
/// window (logical pixels), which a window's own pixels are judged without.
pub struct Pictures {
    pub textures: Vec<(String, (u32, u32))>,
    pub page: Option<(u32, u32)>,
    pub viewport: (u32, u32),
    pub scale: f32,
    pub over: Vec<desk_compositor::Rect>,
}

/// A scene laid out: each window of `plan` where it is drawn, whether from its own page (ADR 0201)
/// or from `parts` of the desk's page (where the page's picture shows it, `page`), where each
/// surface's texture is drawn (`placed`, logical pixels) and, with `pictures`, the size of each
/// picture drawn (`textures`, the desk's page's `pageTexture`) and of the window (`viewport`).
pub fn laid_out(
    plan: Option<&desk_wm::host::Plan>,
    placed: &[(String, desk_compositor::Rect)],
    pictures: Option<&Pictures>,
) {
    if !on() {
        return;
    }
    let at = |r: desk_wm::Rect| json!([r.x, r.y, r.w, r.h]);
    let drawn = |surface: &str| placed.iter().find(|(s, _)| s == surface).map(|(_, r)| r);
    let windows: Vec<Value> = (plan
        .map(|p| p.windows.as_slice())
        .unwrap_or_default()
        .iter())
    .map(|w| {
        let own = crate::web_host::window_pages::surface_of(&w.id);
        json!({ "id": w.id, "rect": at(w.rect), "focused": w.focused,
                "own": drawn(&own).is_some(), "parts": w.page_parts.len(), "page": at(w.page) })
    })
    .collect();
    let surfaces: Vec<Value> = (placed.iter())
        .map(|(s, r)| json!([s, r.x, r.y, r.width, r.height]))
        .collect();
    let mut fields = json!({ "windows": windows, "surfaces": surfaces });
    if let Some(plan) = plan {
        fields["screen"] = json!([plan.screen.w, plan.screen.h]);
    }
    if let Some(p) = pictures {
        let textures: serde_json::Map<String, Value> = (p.textures.iter())
            .map(|(s, (w, h))| (s.clone(), json!([w, h])))
            .collect();
        fields["textures"] = Value::Object(textures);
        fields["pageTexture"] = json!(p.page);
        fields["viewport"] = json!(p.viewport);
        fields["scale"] = json!(p.scale);
        let over: Vec<Value> = (p.over.iter())
            .map(|r| json!([r.x, r.y, r.width, r.height]))
            .collect();
        fields["over"] = json!(over);
    }
    line("win", fields);
}

/// One frame's times: its slot (`slot`, on the trace's clock), and from its start, the scene (laid
/// out again, `laidOut`, or drawn as it was), the swapchain image asked for, and the render with the
/// present or, unseen, the render alone.
pub struct Timed(Option<Frame>);

struct Frame {
    started: Instant,
    laid_out: bool,
    slot: Option<Instant>,
    marks: Vec<f64>,
}

impl Timed {
    /// A frame starts; `laid_out` says whether its scene is laid out again.
    pub fn begin(laid_out: impl FnOnce() -> bool) -> Timed {
        Timed(on().then(|| Frame {
            started: Instant::now(),
            laid_out: laid_out(),
            slot: None,
            marks: Vec::new(),
        }))
    }

    /// The beat it was laid out on.
    pub fn slot(&mut self, slot: Instant) {
        if let Some(frame) = self.0.as_mut() {
            frame.slot = Some(slot);
        }
    }

    /// The next part ended (the scene, then the image).
    pub fn mark(&mut self) {
        if let Some(frame) = self.0.as_mut() {
            frame.marks.push(ms(frame.started));
        }
    }

    /// The frame ended: frame `n` was `shown` in the window, or rendered unseen.
    pub fn end(self, n: u64, shown: bool) {
        let Some(frame) = self.0 else {
            return;
        };
        let took = ms(frame.started);
        let (scene, image, render) = parts(took, &frame.marks);
        line(
            "frame",
            json!({ "n": n, "laidOut": frame.laid_out, "shown": shown, "slot": frame.slot.and_then(at),
                "sceneMs": scene, "acquireMs": image, "presentMs": render, "tickMs": took }),
        );
    }
}

/// A frame's parts from its `total` and the ends of its parts (`marks`): the scene, the image
/// asked for and the render; a part not reached took nothing.
fn parts(total: f64, marks: &[f64]) -> (f64, f64, f64) {
    let scene = marks.first().copied().unwrap_or(total);
    let image = marks.get(1).copied().unwrap_or(scene);
    (scene, image - scene, total - image)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_frames_time_splits_into_its_scene_its_image_and_its_render() {
        assert_eq!(parts(10.0, &[2.0, 5.0]), (2.0, 3.0, 5.0));
        assert_eq!(
            parts(10.0, &[2.0]),
            (2.0, 0.0, 8.0),
            "unseen: no image asked for"
        );
        assert_eq!(parts(10.0, &[]), (10.0, 0.0, 0.0));
    }

    #[test]
    fn a_shake_masks_the_oss_pointer_and_nothing_else() {
        let moved = Input::PointerMoved { x: 1.0, y: 2.0 };
        assert!(!masks(&moved), "no shake: the OS's pointer is heard");
        set_shaking(true);
        assert!(masks(&moved));
        assert!(masks(&Input::PointerLeft));
        assert!(!masks(&Input::WindowFocused { focused: true }));
        set_shaking(false);
        assert!(!masks(&moved));
    }
}
