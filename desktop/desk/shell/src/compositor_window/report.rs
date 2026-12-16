//! What the shell page reports (`compositor_desk`, ADR 0151): what only the page knows of the
//! desk, whose windows `desk-wm` holds (#83) and publishes: each app frame's document and
//! state, the titles of its own views, the top chips' edges, the live budget's two settings, what
//! a window without a live frame says (the page's copy, in the desk's language, with the spread's and
//! the canvas map's), the last desk it took and laid out, where it lays a held window out, whether
//! the canvas map is folded and how wide the person made it, each view's icon, which the map
//! draws in its window (ADR 0273), and the windows Eris is at, which glow (ADR 0271).

use std::collections::BTreeMap;

use desk_wm::{FrameState, TopChrome};
use serde::Deserialize;

/// What a window shows where its app has no live frame: its title, a line, its actions.
#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
pub struct Card {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub line: String,
    #[serde(default)]
    pub actions: Vec<String>,
}

/// One app surface's frame in the page.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct FrameReport {
    pub app: String,
    /// The surface's host, `<surface>.<app label>`.
    pub host: String,
    /// The document its page shows.
    pub src: String,
    /// How many times the frame loaded in the page.
    #[serde(default)]
    pub loads: u64,
    #[serde(default)]
    pub state: FrameState,
    /// What its window says while the frame is away or not answering.
    #[serde(default)]
    pub card: Option<Card>,
    /// A surface the page places itself, outside every window (an overlay, an edge bar, #55):
    /// where its frame is on the page.
    #[serde(default)]
    pub place: Option<Place>,
}

/// Where the page lays out a surface of its own system layer, in CSS pixels.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// Shown: in the page and not hidden.
    #[serde(default)]
    pub shown: bool,
    #[serde(default)]
    pub layer: Layer,
    /// Where the page stacks it in its layer: an overlay shown later is raised above the others.
    #[serde(default)]
    pub z: f64,
}

/// Where in the system layer an app surface of the page's goes (ADR 0160): an edge bar under the
/// page's own parts (its bars and pills float above it), an overlay (the palette, the first run, a
/// permission prompt) above them, as the page stacks them.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Layer {
    #[default]
    Edge,
    Overlay,
}

/// A part of the desk's system surface where the page shows it (`desk_web::sender::PARTS`).
#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
pub struct PartReport {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl PartReport {
    /// Its box, when it names a part the compositor knows and has a size.
    pub fn known(&self) -> Option<desk_wm::Rect> {
        desk_web::sender::part(&self.id)?;
        let finite = [self.x, self.y, self.width, self.height]
            .iter()
            .all(|v| v.is_finite());
        (finite && self.width > 0.0 && self.height > 0.0)
            .then(|| desk_wm::Rect::new(self.x, self.y, self.width, self.height))
    }
}

/// The live budget's settings (`desk.surfaces.live`, `desk.display.unload-after`).
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BudgetSettings {
    pub live: usize,
    #[serde(default)]
    pub after_ms: f64,
}

impl Default for BudgetSettings {
    fn default() -> Self {
        BudgetSettings {
            live: 8,
            after_ms: 0.0,
        }
    }
}

/// Labels for the placeholders the compositor draws itself, the spread's and the canvas map's.
#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
pub struct Copy {
    /// A frame that died, while it loads again.
    #[serde(default)]
    pub crashed: String,
    /// A frame not painted yet.
    #[serde(default)]
    pub loading: String,
    #[serde(default)]
    pub spread: SpreadCopy,
    #[serde(default)]
    pub map: MapCopy,
}

/// What the spread says (ADR 0116): `{n}` and `{m}` count windows, `{q}` is what was typed,
/// `{title}` a window's title.
#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct SpreadCopy {
    pub label: String,
    pub filter: String,
    pub count: String,
    pub count_of: String,
    pub hint: String,
    pub no_match: String,
    pub option: String,
    pub option_asleep: String,
}

/// What the canvas map says (ADR 0082).
#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct MapCopy {
    pub label: String,
    pub show: String,
    pub fold: String,
}

/// The canvas map as the person left it: folded to its button, and its box's width in CSS pixels
/// once they resized it (`desk_wm::map_size`; the session keeps both). While a window fills the
/// whole app the map goes with the right rail (ADR 0221): `shift` is how far the rail has slid
/// toward the edge, in CSS pixels, and `away` that it is out of the app.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(default)]
pub struct MapState {
    pub folded: bool,
    pub width: Option<f64>,
    pub shift: f32,
    pub away: bool,
}

/// The shell page's report.
#[derive(Clone, Debug, Deserialize)]
pub struct DeskReport {
    /// Counts up with every report; an older one arriving late is ignored.
    pub seq: u64,
    /// The page's size in CSS pixels.
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub frames: Vec<FrameReport>,
    /// The parts of its system layer it shows, each drawn whole above every window (ADR 0160).
    #[serde(default)]
    pub parts: Vec<PartReport>,
    /// The titles of the page's own views, by view.
    #[serde(default)]
    pub titles: BTreeMap<String, String>,
    /// The icon of every view a window of the desktop in front shows, by view as the window
    /// manager resolves it (`app:<id>` for an app's surface): SVG path data on the runtime's
    /// 24 grid (`shell/icons.ts`), what its title bar shows and the map draws (ADR 0273).
    #[serde(default)]
    pub icons: BTreeMap<String, String>,
    #[serde(default)]
    pub top: TopChrome,
    #[serde(default)]
    pub budget: BudgetSettings,
    #[serde(default)]
    pub copy: Copy,
    /// The last desk `desk-wm` published that the page took and laid out (`desk://compositor-wm`).
    #[serde(default)]
    pub applied: u64,
    /// The window the page lays out where a gesture holds it (`desk://compositor-held`).
    #[serde(default)]
    pub held: Option<Held>,
    /// The canvas map, which the compositor draws (#54).
    #[serde(default)]
    pub map: MapState,
    /// The windows Eris looks at or uses now (ADR 0271).
    #[serde(default)]
    pub lit: Vec<Lit>,
    /// Each agent at work's links to the windows it looks at (ADR 0460).
    #[serde(default, rename = "talkLinks")]
    pub talk_links: Vec<TalkLink>,
}

/// A dashed link from an agent at work to a window it looks at (ADR 0407, ADR 0460). The page
/// supplies its source, the agent's face where the page shows it (Eris's figure, a floating
/// profile); the compositor owns its destination, the window as it draws it.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct TalkLink {
    /// The window the agent looks at.
    pub window: String,
    /// The agent's face, in CSS pixels.
    pub from: desk_wm::Rect,
    /// Whether the face is a circle, inscribed in `from`: the link leaves from its rim.
    #[serde(default)]
    pub round: bool,
    /// Whether it is drawn at full strength; softer when not.
    #[serde(default)]
    pub lit: bool,
}

/// A window Eris is at, and how brightly its frame glows: softly while she looks at it, fully
/// while she uses it, and in between while the glow comes and goes. Or one an agent at work uses,
/// `by` an agent, which glows in the agents' colour (ADR 0775).
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Lit {
    pub window: String,
    #[serde(default)]
    pub level: f32,
    #[serde(default)]
    pub by: LitWho,
}

/// Whose work lights a window, as the page names it.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LitWho {
    #[default]
    Eris,
    Agent,
}

impl DeskReport {
    /// How brightly window `id`'s frame glows, 0 (no one is at it) to 1, and whose work it is.
    pub fn glow_of(&self, id: &str) -> (f32, desk_compositor::LitBy) {
        let lit = self.lit.iter().find(|l| l.window == id);
        let level = lit.map_or(0.0, |l| l.level).clamp(0.0, 1.0);
        let by = match lit.map(|l| l.by) {
            Some(LitWho::Agent) => desk_compositor::LitBy::Agent,
            _ => desk_compositor::LitBy::Eris,
        };
        (level, by)
    }
}

/// Where the page lays a held window out, in CSS pixels.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Held {
    pub window: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl desk_wm::Seen for DeskReport {
    fn title(&self, view: &str) -> Option<String> {
        self.titles.get(view).cloned()
    }
}

#[cfg(test)]
#[path = "report_lit_tests.rs"]
mod lit_tests;

#[cfg(test)]
mod tests {
    use super::{DeskReport, Layer};
    use desk_compositor::LitBy;
    use desk_wm::{FrameState, Seen};
    use serde_json::json;

    #[test]
    fn a_report_reads_the_pages_frames_and_titles() {
        let report: DeskReport = serde_json::from_value(json!({
            "seq": 3, "width": 1280, "height": 800, "applied": 2,
            "frames": [{ "app": "e2e.hello", "host": "main.e2e-hello",
                "src": "desk-app-surface://main.e2e-hello/index.html", "loads": 2, "state": "late",
                "card": { "title": "Not responding", "line": "Hello has not answered", "actions": ["Wait", "Stop"] } }],
            "titles": { "launcher": "Launcher" },
            "icons": { "app:e2e.hello": "M4 12h16" },
            "top": { "left": 300, "right": 260 },
            "budget": { "live": 4, "afterMs": 300000 },
            "map": { "folded": false, "width": 288 }
        }))
        .unwrap();
        assert_eq!(report.icons["app:e2e.hello"], "M4 12h16");
        assert_eq!(report.map.width, Some(288.0));
        assert_eq!(report.applied, 2);
        assert_eq!(report.frames[0].state, FrameState::Late);
        assert_eq!(report.frames[0].card.as_ref().unwrap().actions.len(), 2);
        assert_eq!(report.title("launcher").as_deref(), Some("Launcher"));
        assert_eq!((report.budget.live, report.top.left), (4, Some(300.0)));
    }

    #[test]
    fn a_report_names_the_windows_eris_is_at_and_how_brightly_each_glows() {
        let report: DeskReport = serde_json::from_value(json!({
            "seq": 1, "width": 1280, "height": 800,
            "lit": [{ "window": "endue.mail", "level": 0.6 }, { "window": "window-1", "level": 1 },
                { "window": "window-2", "level": 4 }, { "window": "window-3" },
                { "window": "local:codex", "level": 0.6, "by": "agent" }]
        }))
        .unwrap();
        let level = |id: &str| report.glow_of(id).0;
        assert_eq!(level("endue.mail"), 0.6);
        assert_eq!(level("window-1"), 1.0);
        assert_eq!(level("window-2"), 1.0, "never past full");
        assert_eq!(level("window-3"), 0.0, "no level: dark");
        assert_eq!(level("endue.notes"), 0.0, "she is not at it");
        // Hers unless the page says an agent's (ADR 0775).
        assert_eq!(report.glow_of("endue.mail").1, LitBy::Eris);
        assert_eq!(report.glow_of("local:codex"), (0.6, LitBy::Agent));
        // A page that says nothing of it lights nothing.
        let quiet: DeskReport =
            serde_json::from_value(json!({ "seq": 1, "width": 1280, "height": 800 })).unwrap();
        assert_eq!(quiet.glow_of("endue.mail"), (0.0, LitBy::Eris));
    }

    #[test]
    fn a_report_names_each_agents_links_from_its_face_and_none_when_it_says_nothing() {
        let report: DeskReport = serde_json::from_value(json!({
            "seq": 1, "width": 1280, "height": 800,
            "talkLinks": [
                { "window": "endue.notes", "from": { "x": 40.5, "y": 200, "w": 48, "h": 48 },
                  "round": true, "lit": true },
                { "window": "endue.mail", "from": { "x": 656, "y": 40, "w": 128, "h": 138 } }
            ]
        }))
        .unwrap();
        let links: Vec<_> = (report.talk_links.iter())
            .map(|l| (l.window.as_str(), l.from, l.round, l.lit))
            .collect();
        assert_eq!(
            links,
            [
                (
                    "endue.notes",
                    desk_wm::Rect::new(40.5, 200.0, 48.0, 48.0),
                    true,
                    true
                ),
                (
                    "endue.mail",
                    desk_wm::Rect::new(656.0, 40.0, 128.0, 138.0),
                    false,
                    false
                ),
            ]
        );
        let quiet: DeskReport =
            serde_json::from_value(json!({ "seq": 1, "width": 1280, "height": 800 })).unwrap();
        assert!(quiet.talk_links.is_empty());
    }

    #[test]
    fn a_report_names_its_system_parts_and_its_overlays_layer() {
        let report: DeskReport = serde_json::from_value(json!({
            "seq": 1, "width": 1280, "height": 800,
            "frames": [{ "app": "desk.palette", "host": "main.desk-palette",
                "src": "desk-app-surface://main.desk-palette/index.html", "loads": 1, "state": "live",
                "place": { "x": 0, "y": 0, "width": 1280, "height": 800, "shown": true,
                    "layer": "overlay" } },
                { "app": "endue.dock", "host": "main.endue-dock",
                "src": "desk-app-surface://main.endue-dock/index.html",
                "place": { "x": 80, "y": 700, "width": 900, "height": 72, "shown": true } }],
            "parts": [
                { "id": "desk.agents", "x": 24, "y": 300, "width": 56, "height": 200 },
                { "id": "desk.nope", "x": 0, "y": 0, "width": 10, "height": 10 },
                { "id": "desk.rail", "x": 1200, "y": 60, "width": 0, "height": 300 }
            ]
        }))
        .unwrap();
        let layer = |i: usize| report.frames[i].place.unwrap().layer;
        assert_eq!((layer(0), layer(1)), (Layer::Overlay, Layer::Edge));
        let known: Vec<_> = report.parts.iter().filter_map(|p| p.known()).collect();
        assert_eq!(
            known,
            [desk_wm::Rect::new(24.0, 300.0, 56.0, 200.0)],
            "an unknown or empty one is no part"
        );
    }
}
