//! What compositor mode tells checks (development builds, #52, #81): the composed frame as a PNG,
//! read back from the GPU (`compositor_capture`), and what every surface painted, where it is drawn
//! and which parts of it nothing covers, the windows the compositor hosts and the live set, and
//! where each open popup widget is drawn from, once it painted (`compositor_stats`).

use desk_wm::host::{intersect, subtract};
use serde_json::{Value, json};

use super::CompositorWindow;

/// What the event loop did so far (`pump::Counts`): its turns, CEF's work calls, the time those
/// took and how many ran 5 ms or more (CEF's busy-wait, ADR 0159), for checks at rest (#147).
fn pump(counts: crate::pump::Counts) -> Value {
    json!({ "turns": counts.turns, "works": counts.works,
        "work_ms": counts.work.as_secs_f64() * 1000.0, "long": counts.long })
}

/// `[x, y, w, h]`.
fn quad(r: desk_wm::Rect) -> [f64; 4] {
    [r.x, r.y, r.w, r.h]
}

impl CompositorWindow {
    /// The composed frame as a PNG at `path` (development builds: checks and screenshots).
    pub fn capture(&mut self, path: &str) -> Result<Value, String> {
        self.compose();
        // The render thread draws the scene laid out for this capture next (#249).
        self.shared.lock().dirty = true;
        let (target, device, queue) = self.shared.lock().drawn_off_screen(&self.scene);
        let rgba = target
            .read_rgba(&device, &queue)
            .map_err(|e| e.to_string())?;
        let (w, h) = self.scene.viewport();
        let file = std::fs::File::create(path).map_err(|e| e.to_string())?;
        let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), w, h);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        // Capture runs on the event loop while the compositor continues presenting frames.
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(&rgba).map_err(|e| e.to_string())?;
        writer.finish().map_err(|e| e.to_string())?;
        Ok(json!({ "path": path, "width": w, "height": h, "nodes": self.scene.len() }))
    }

    /// Where app `app` is drawn, in the window's logical pixels, and the parts of it no
    /// window above covers: its pane's body in a window, or where the page lays it out.
    fn placed(&self, app: &str) -> Option<(desk_wm::Rect, Vec<desk_wm::Rect>)> {
        let report = self.hosted.report()?;
        if let Some(p) = (report.frames.iter().find(|f| f.app == app)).and_then(|f| f.place) {
            let at = desk_wm::Rect::new(p.x, p.y, p.width, p.height);
            return Some((at, if p.shown { vec![at] } else { Vec::new() }));
        }
        let plan = self.hosted.plan()?;
        let screen = desk_wm::Rect::new(0.0, 0.0, plan.screen.w, plan.screen.h);
        let (i, pane) = (plan.windows.iter().enumerate()).rev().find_map(|(i, w)| {
            let pane = w.panes.iter().find(|p| p.app.as_deref() == Some(app))?;
            Some((i, pane))
        })?;
        let above: Vec<desk_wm::Rect> = plan.windows[i + 1..].iter().map(|w| w.seen()).collect();
        // Where the canvas's zoom draws it (ADR 0550).
        let body = plan.windows[i].on_screen(pane.body);
        let open = intersect(body, screen).map_or_else(Vec::new, |b| subtract(b, &above));
        Some((body, open))
    }

    /// Hold the window manager's clock (`{ "hold": true }` where it is now, `{ "at": ms }` there,
    /// `{ "at": null }` lets it run) and draw again; answers where it is now, in milliseconds.
    pub fn clock_check(&mut self, args: &Value) -> Value {
        let now = std::time::Instant::now();
        match args.get("at") {
            Some(Value::Null) => self.hosted.hold_clock(None),
            Some(at) => self.hosted.hold_clock(at.as_f64()),
            None if args.get("hold").and_then(Value::as_bool) == Some(true) => {
                let at = self.hosted.ms(now);
                self.hosted.hold_clock(Some(at));
            }
            None => {}
        }
        self.shared.lock().dirty = true;
        json!({ "now": self.hosted.ms(now) })
    }

    /// What each surface did, and the hosted desk, for checks (development builds).
    pub fn stats(&self) -> Value {
        let drawn = self.render.state();
        let composed = self.shared.lock();
        let mut surfaces = serde_json::Map::new();
        for (surface, app, asleep) in self.hosted.surfaces().made() {
            let (counts, state) = self
                .host
                .counts(&surface)
                .map_or((json!(null), json!("none")), |(c, s, _)| {
                    (json!(c), json!(format!("{s:?}")))
                });
            let attached = composed.attached.get(&surface).copied().unwrap_or_default();
            let texture = composed
                .texture_of(&surface)
                .and_then(|id| composed.frames.size(id));
            let placed = self.placed(&app);
            let pieces: Vec<[f64; 4]> = placed
                .as_ref()
                .map(|(_, open)| open.iter().copied().map(quad).collect())
                .unwrap_or_default();
            let loads = self.hosted.frame(&app).map(|f| f.loads);
            // Where its page was told it is, the screen its popups are placed in (#156).
            let screen = self.host.told(&surface);
            surfaces.insert(
                surface,
                json!({ "app": app, "state": state, "asleep": asleep, "counts": counts,
                "attached": attached.0, "refused": attached.1, "texture": texture,
                "pieces": pieces, "loads": loads, "rect": placed.map(|(at, _)| quad(at)),
                "screen": screen }),
            );
        }
        let windows: Vec<Value> = (self.hosted.plan().map(|p| p.windows.as_slice()))
            .unwrap_or_default()
            .iter()
            .map(|w| {
                let panes: Vec<Value> = (w.panes.iter())
                    .map(|p| json!({ "id": p.id, "app": p.app, "rect": quad(p.rect) }))
                    .collect();
                // Where its title bar drags: between its icon and its tools (the motion gate's grip).
                let (start, end) = w.title_insets();
                json!({ "id": w.id, "rect": quad(w.rect), "focused": w.focused, "title": w.title,
                    "titleInsets": [start, end], "panes": panes })
            })
            .collect();
        let page = self.page.lock().counts.clone();
        // Each popup widget that painted, at its place in its surface's view (#156).
        let popups: serde_json::Map<String, Value> = (composed.popups.keys())
            .filter_map(|s| {
                let (p, _, size) = composed.popup_of(s)?;
                Some((
                    s.clone(),
                    json!({ "place": [p.x, p.y, p.width, p.height], "texture": size }),
                ))
            })
            .collect();
        // The system layer (ADR 0160): the system surfaces and their callers, the desk's parts the
        // last scene drew whole, and the app surfaces the page lays out there, by layer.
        let system: Vec<Value> = (desk_web::sender::System::ALL.iter())
            .map(|s| json!({ "id": s.id(), "role": format!("{:?}", s.role()), "caller": s.caller() }))
            .collect();
        let layers: Vec<Value> = (self.hosted.report().map(|r| r.frames.as_slice()))
            .unwrap_or_default()
            .iter()
            .filter_map(|f| {
                f.place.map(|p| {
                    json!({ "app": f.app, "shown": p.shown,
                "layer": format!("{:?}", p.layer).to_lowercase() })
                })
            })
            .collect();
        // Each window's own page (ADR 0201) and each web view (ADR 0216): what it painted, and the
        // texture the scene drew.
        let own = |is: fn(&str) -> bool| -> serde_json::Map<String, Value> {
            (self.host.surfaces().into_iter())
                .filter(|s| is(s))
                .filter_map(|s| {
                    let (counts, state, _) = self.host.counts(&s)?;
                    let texture = composed
                        .texture_of(&s)
                        .and_then(|id| composed.frames.size(id));
                    let state = format!("{state:?}");
                    Some((
                        s,
                        json!({ "counts": counts, "state": state, "texture": texture }),
                    ))
                })
                .collect()
        };
        let pages = own(crate::web_host::window_pages::is_window_page);
        let web = own(crate::web_host::web_rules::is_web_view);
        json!({
            "page": page,
            "pages": pages,
            "web": web,
            "system": { "surfaces": system, "parts": self.parts.0, "order": self.parts.1, "apps": layers },
            "surfaces": surfaces,
            "popups": popups,
            "windows": windows,
            "live": self.hosted.live(),
            "browsers": self.host.browsers(),
            "native": self.native.stats(),
            "relayed": self.relay.counts(),
            "composed": self.composed,
            "drawn": drawn.drawn,
            "presented": drawn.presented,
            "hz": self.rate,
            "pump": pump(self.desk.pump.counts()),
            "slow_presents": drawn.slow,
            "occluded": self.occluded,
            "presenting": drawn.presenting,
            "adapter": format!("{} ({:?})", self.gpu.adapter.name, self.gpu.adapter.backend),
            "gpu": self.gpu_stats(),
            "wm": self.wm_state(),
        })
    }
}
