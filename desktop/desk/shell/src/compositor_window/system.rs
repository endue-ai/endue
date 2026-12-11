//! The compositor's system layer (#55, ADR 0160): above every window and below the compositor's own
//! overlays, the system surfaces where the desk's page lays them out. Back to front:
//!
//! - the edge bars' app surfaces (the dock), under the page's own bars and pills, as the page
//!   stacks them;
//! - the desk's system surface, the page's pixels: wherever no window lies over a part of another
//!   window that the page draws (`Plan::page`) and no edge bar lies over a window, and, whole, the
//!   box of each part of its system layer it names (`desk_web::sender::PARTS`: the bars' content,
//!   the bottom edge's controls, Eris and the agents' floating profiles, the notices), whatever
//!   lies under it, so a bar over a window's part is never cut; under those parts, each agent's
//!   dashed links to the windows it looks at (`talk_link.rs`, ADR 0460);
//! - the canvas map (`draw_map.rs`), over the bars;
//! - each modal's scrim the page has open: the theme's dialog scrim over everything drawn so far,
//!   every window, the dock and the map included; the page paints none, as it could dim only its
//!   own pixels (ADR 0180);
//! - what the desk opens over all that, whole: the settings, the studios, the dialogs, menus, hover
//!   cards and popovers (the parts of `Level::Front`);
//! - the overlays' app surfaces (the palette, the first run, a permission prompt), above it all,
//!   as the page stacks them: one shown later over the others.
//!
//! The pieces never overlap, so no pixel of the page blends twice. A named part takes the pointer
//! everywhere it is drawn, an edge bar's surface included, and so does a scrim, for the page: a
//! press outside a modal is the modal's, never a window's; the rest of the page takes it outside
//! windows, but where an edge bar's surface lies under it, so the bar's app hears its own
//! presses; over a window the pointer goes to what the window shows, and the page hears the press
//! there as well (ADR 0150). Nothing of a window lies over the layer: the window manager finds no
//! grip or title bar under a part or a surface of it (`over_windows`), so a press on an overlay
//! over a window's edge is the overlay's. A window under an edge bar is under it whole: what the
//! page draws of it (its icon, its tools, its own views) is drawn with the window, never above the
//! bar. A window's popup, drawn above every window and under this layer, may lie past its window
//! or over another's tools the page draws: the page's own pieces leave out its box
//! (`draw_popup.rs`).

use desk_compositor::glam::Vec2;
use desk_compositor::{Chrome, NodeId, Rect, RectNode, Scene, SceneError};
use desk_web::sender::Level;
use desk_wm::host::{intersect, subtract};
use desk_wm::interact::grip_at;
use desk_wm::{Plan, Point};

use super::draw::{Drawn, Into, Shown, Sources, page_part, pass, rect, surface, target};
use super::hosted::Hosted;
use super::report::{DeskReport, Layer, PartReport};

/// The desk's system surface split for drawing: its named parts' boxes (each less those of the
/// parts before it, the front's first), by part id in the page's order, the rest of the page's own
/// pieces, less every part, and the boxes of the modals' scrims, which the compositor fills over
/// whatever lies under them.
#[derive(Debug, Default, PartialEq)]
pub struct Pieces {
    pub page: Vec<desk_wm::Rect>,
    pub parts: Vec<(String, Vec<desk_wm::Rect>)>,
    pub scrims: Vec<desk_wm::Rect>,
}

/// Where a part `id` goes among what the compositor draws of its own.
fn level(id: &str) -> Level {
    desk_web::sender::part(id).map_or(Level::Bar, |p| p.level)
}

/// Where the desk's system surface is drawn above every window. What the desk opens over its
/// bars lies above them in the page too: where a dialog's box meets a bar's (Eris's figure under
/// the desktops' overview), the page's pixels there are the dialog's, drawn with it, above the
/// map and the scrims.
pub fn pieces(page: &[desk_wm::Rect], hosted: &Hosted) -> Pieces {
    let named = hosted
        .report()
        .map(|r| r.parts.as_slice())
        .unwrap_or_default();
    let mut known: Vec<(usize, &str, desk_wm::Rect)> = (named.iter().enumerate())
        .filter_map(|(i, p)| Some((i, p.id.as_str(), p.known()?)))
        .collect();
    // No pixel of the page's: the compositor's fill.
    let scrims = (known.iter())
        .filter(|(_, id, _)| level(id) == Level::Scrim)
        .map(|(.., at)| *at)
        .collect();
    known.retain(|(_, id, _)| level(id) != Level::Scrim);
    // The front first, each in the page's order, which the parts keep.
    known.sort_by_key(|(i, id, _)| (level(id) != Level::Front, *i));
    let mut taken: Vec<desk_wm::Rect> = Vec::new();
    let mut parts: Vec<(usize, String, Vec<desk_wm::Rect>)> = Vec::new();
    for (i, id, at) in known {
        let more = subtract(at, &taken);
        taken.extend(more.iter().copied());
        parts.push((i, id.to_owned(), more));
    }
    parts.sort_by_key(|(i, ..)| *i);
    let rest = page.iter().flat_map(|p| subtract(*p, &taken)).collect();
    Pieces {
        page: rest,
        parts: parts
            .into_iter()
            .map(|(_, id, boxes)| (id, boxes))
            .collect(),
        scrims,
    }
}

/// What lies over every window, as the page lays it out: the boxes of its named parts and of the
/// app surfaces it shows itself (the edge bars, the overlays: the palette, a permission
/// question, which cover the windows whole). A press there is theirs: no window's grip or title bar
/// lies above them, so the window manager finds no gesture there and shows no cursor of its own.
pub fn over_windows(report: &DeskReport) -> Vec<desk_wm::Rect> {
    // A part drawn over the windows that hears nothing (the status line's text) leaves the press
    // to the window under it, whose own page has its tools (ADR 0201).
    let parts = (report.parts.iter())
        .filter(|p| desk_web::sender::part(&p.id).is_some_and(|s| s.hears()))
        .filter_map(PartReport::known);
    let placed = (report.frames.iter())
        .filter_map(|f| f.place.filter(|p| p.shown))
        .map(|p| desk_wm::Rect::new(p.x, p.y, p.width, p.height));
    parts.chain(placed).collect()
}

/// Whether CSS point `at` is on a grip of the window topmost there, with nothing of the system
/// layer over it: a press there goes to the page, which finds the grip, and not to the surface the
/// grip lies on. On an overlay over a window's edge it is the overlay's (a permission question's
/// button over a grip never reached the question, and the keys went to the window in use).
pub fn on_grip(hosted: &Hosted, at: Point) -> bool {
    grip_window(hosted, at).is_some()
}

/// The window whose grip lies at `at`, as `on_grip` finds it: its page finds the grip (ADR 0201).
pub fn grip_window(hosted: &Hosted, at: Point) -> Option<String> {
    let plan = hosted.plan()?;
    let inside =
        |r: desk_wm::Rect| at.x >= r.x && at.x < r.right() && at.y >= r.y && at.y < r.bottom();
    let over = hosted.report().map(over_windows).unwrap_or_default();
    if over.into_iter().any(inside) {
        return None;
    }
    // A zoomed window's grips are where the zoom draws them (ADR 0550).
    (plan.windows.iter().rev())
        .find(|w| inside(w.seen()))
        .filter(|w| grip_at(w.rect, desk_wm::unzoomed(at, w.zoom)).is_some())
        .map(|w| w.id.clone())
}

/// The boxes of the edge bars' app surfaces the page shows.
fn edges(hosted: &Hosted) -> Vec<desk_wm::Rect> {
    let frames = hosted
        .report()
        .map(|r| r.frames.as_slice())
        .unwrap_or_default();
    (frames.iter())
        .filter_map(|f| f.place.filter(|p| p.shown && p.layer == Layer::Edge))
        .map(|p| desk_wm::Rect::new(p.x, p.y, p.width, p.height))
        .collect()
}

/// Draw the system layer into `desk` above the windows of `plan`.
pub fn draw(
    scene: &mut Scene,
    chrome: &mut Chrome,
    desk: NodeId,
    plan: &Plan,
    hosted: &Hosted,
    from: &Sources,
    drawn: &mut Drawn,
) -> Result<(), SceneError> {
    app_surfaces(scene, chrome, desk, hosted, from, Layer::Edge, drawn)?;
    drawn.order.push(super::PAGE.to_owned());
    let split = pieces(&plan.page, hosted);
    let windows: Vec<desk_wm::Rect> = plan.windows.iter().map(|w| w.seen()).collect();
    let bars = edges(hosted);
    // A window's popup lies above the page's own pieces, which show windows' parts or nothing
    // there, and may reach past its window: it is drawn there, and hears the pointer.
    let popups: Vec<desk_wm::Rect> = drawn.popups.iter().map(|(_, at)| *at).collect();
    let own: Vec<desk_wm::Rect> = (split.page.iter())
        .flat_map(|p| subtract(*p, &popups))
        .collect();
    for piece in &own {
        for open in subtract(*piece, &windows) {
            for clear in subtract(open, &bars) {
                page_part(
                    scene,
                    desk,
                    rect(clear),
                    rect(clear),
                    from,
                    &mut drawn.shown,
                )?;
            }
            for over in covered(open, &bars) {
                unheard(scene, desk, over, from)?;
            }
        }
        // What the page draws of a window stays with its window, under the edge bars: drawn over
        // a bar, a window's icon and tools would show where the bar's app hears the press.
        for over in covered(*piece, &windows) {
            for clear in subtract(over, &bars) {
                unheard(scene, desk, clear, from)?;
            }
        }
    }
    let (front, under): (Vec<_>, Vec<_>) =
        (split.parts.iter()).partition(|(id, _)| level(id) == Level::Front);
    // Each agent's links to the windows it looks at, to each as drawn, under the parts: a link
    // passes under Eris and the agents' floating profiles it leaves from (ADR 0460).
    let links = hosted.report().map(|r| r.talk_links.as_slice());
    for link in links.unwrap_or_default() {
        if let Some((_, at)) = drawn.windows.iter().find(|(id, _)| id == &link.window) {
            talk_link::draw(scene, desk, chrome.theme(), link, *at)?;
        }
    }
    for (id, boxes) in under {
        whole(scene, desk, id, boxes, from, drawn)?;
    }
    if let Some(map) = &from.map {
        drawn.map = Some(super::draw_map::draw(scene, chrome, desk, map)?);
        let layout = map.layout;
        drawn.over.push(if map.folded {
            layout.button
        } else {
            layout.outer
        });
    }
    for at in &split.scrims {
        scrim(scene, chrome, desk, *at, &mut drawn.shown)?;
        drawn.parts.push("desk.scrim".to_owned());
        drawn.over.push(rect(*at));
    }
    for (id, boxes) in front {
        whole(scene, desk, id, boxes, from, drawn)?;
    }
    app_surfaces(scene, chrome, desk, hosted, from, Layer::Overlay, drawn)
}

/// What of `piece` lies over `windows`, each pixel in one box only: where windows overlap, the
/// page's pixels there are drawn once. Drawn once a window, a soft shadow of the page's (a bar's
/// tooltip, a popover) over a pile of windows darkened with every window under it.
pub fn covered(piece: desk_wm::Rect, windows: &[desk_wm::Rect]) -> Vec<desk_wm::Rect> {
    (windows.iter().enumerate())
        .filter_map(|(i, w)| Some((i, intersect(piece, *w)?)))
        .flat_map(|(i, over)| subtract(over, &windows[..i]))
        .collect()
}

/// The page's pixels of part `id`, in its boxes.
fn whole(
    scene: &mut Scene,
    desk: NodeId,
    id: &str,
    boxes: &[desk_wm::Rect],
    from: &Sources,
    drawn: &mut Drawn,
) -> Result<(), SceneError> {
    let heard = desk_web::sender::part(id).is_none_or(|p| p.hears());
    for at in boxes {
        if heard {
            page_part(scene, desk, rect(*at), rect(*at), from, &mut drawn.shown)?;
        } else {
            unheard(scene, desk, *at, from)?;
        }
    }
    drawn.parts.push(id.to_owned());
    drawn.over.extend(boxes.iter().map(|at| rect(*at)));
    Ok(())
}

/// A modal's scrim at `at`: the theme's dialog scrim (`dialogScrim`, the spread's too) over
/// everything drawn so far, blurred where the theme asks for it. The page hears the pointer on it,
/// where its own scrim lies unpainted: a press outside the modal is the modal's.
fn scrim(
    scene: &mut Scene,
    chrome: &Chrome,
    desk: NodeId,
    at: desk_wm::Rect,
    shown: &mut Shown,
) -> Result<(), SceneError> {
    let theme = chrome.theme();
    let fill = RectNode {
        backdrop: theme.backdrop(theme.spread.scrim),
        ..RectNode::new(rect(at), theme.spread.scrim)
    };
    let node = scene.insert(desk, fill)?;
    shown.push((
        node,
        target(super::PAGE, Vec2::new(at.x as f32, at.y as f32)),
    ));
    Ok(())
}

/// The page's pixels at `at`, seen but letting the pointer through to what lies under them.
fn unheard(
    scene: &mut Scene,
    desk: NodeId,
    at: desk_wm::Rect,
    from: &Sources,
) -> Result<(), SceneError> {
    let mut seen = Shown::new();
    page_part(scene, desk, rect(at), rect(at), from, &mut seen)?;
    pass(scene, seen.into_iter().map(|(node, _)| node))
}

/// The page's own app surfaces of `layer`, where it lays them out and stacked as it stacks them
/// (a permission question shown over the palette is in front of it, and the palette opened over a
/// question in front of that), so what shows in front takes the pointer, as the page's focus has
/// it; the spread draws them under its scrim too (#54).
pub(super) fn app_surfaces(
    scene: &mut Scene,
    chrome: &mut Chrome,
    desk: NodeId,
    hosted: &Hosted,
    from: &Sources,
    layer: Layer,
    drawn: &mut Drawn,
) -> Result<(), SceneError> {
    let frames = (hosted.report().map(|r| r.frames.as_slice())).unwrap_or_default();
    let mut placed: Vec<_> = (frames.iter())
        .filter_map(|f| Some((f, f.place.filter(|p| p.shown && p.layer == layer)?)))
        .collect();
    placed.sort_by(|(_, a), (_, b)| a.z.total_cmp(&b.z));
    for (frame, p) in placed {
        let at = Rect::new(p.x as f32, p.y as f32, p.width as f32, p.height as f32);
        let into = Into {
            group: desk,
            to: at,
            at: Vec2::ZERO,
            title: &frame.app,
        };
        surface(scene, chrome, &into, &frame.app, hosted, from, drawn)?;
        drawn.order.push(frame.app.clone());
        drawn.over.push(at);
    }
    // Their popups, whole, over the layer.
    let screen = hosted.plan().map(|p| p.screen);
    let whole = screen.map_or(Rect::new(0.0, 0.0, 0.0, 0.0), |s| {
        Rect::new(0.0, 0.0, s.w as f32, s.h as f32)
    });
    super::draw_popup::flush(scene, desk, whole, from, drawn)
}

#[cfg(test)]
#[path = "system_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "system_stack_tests.rs"]
mod stack_tests;

#[path = "talk_link.rs"]
mod talk_link;

#[cfg(test)]
#[path = "system_pile_tests.rs"]
mod pile_tests;
