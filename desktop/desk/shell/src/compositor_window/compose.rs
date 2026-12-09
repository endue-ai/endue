//! Laying the compositor window's scene out again (#81, #54): from the hosted desk, the frames the
//! surfaces attached, the spread while it is open and the canvas map with its windows' icons (made
//! here, under the compositor's lock, once each, ADR 0273); then what the scene drew goes to
//! the input router, the window manager's cards, the spread, the map and accessibility, and where
//! it drew each app surface to the web host, the screen its popups are placed in (#156). A frame
//! for which only surfaces' pictures changed (a caret's blink, a page's own animation) draws the
//! scene as it was laid out: laying it out took 30 to 40 ms of the debug build's main thread a
//! frame, most of what a blinking caret cost a desk at rest (R1). The render thread draws what it
//! laid out (`render_thread.rs`, #249).

use std::time::Instant;

use desk_boot::report::Channel;

use super::composed::window::{Paned, waits_for};
use super::hosted::Hosted;
use super::{CompositorWindow, PAGE, draw, draw_map};
use crate::web_host::render::popup_screen::App;
use crate::web_host::window_pages;

impl CompositorWindow {
    /// The scene the next frame draws: laid out again when the desk changed (`Composed::dirty`),
    /// as it was when only surfaces' pictures did (`Composed::repainted`).
    pub(super) fn scene_for_frame(&mut self) {
        if self.shared.lock().dirty {
            self.compose();
        } else {
            self.repaint();
        }
    }

    /// Only surfaces' pictures changed: the scene stays as it was laid out, the canvas map's
    /// icons with it, and the render thread draws it again.
    fn repaint(&mut self) {
        self.shared.lock().repainted.clear();
    }

    /// Lay the scene out again from the hosted desk and the frames the surfaces attached, and tell
    /// the input router what each node shows.
    pub(super) fn compose(&mut self) {
        let scale = self.window.scale_factor() as f32;
        let folded = self.map_folded();
        let held = self.mapping.held();
        let reported = self.hosted.report().and_then(|r| r.map.width);
        let width = self.mapping.width(reported);
        let layout = folded.and_then(|_| draw_map::layout(&self.hosted, held, width));
        let at = self.hosted.ms(Instant::now());
        self.hosted.follow_anchors();
        // A window's page's picture whose panes' apps have theirs shows now (ADR 0233).
        let paned = paned(&self.hosted, scale);
        self.shared.lock().pages_wait(&paned, scale);
        let boxes = self.host.web_boxes();
        let web = |host: &str| boxes.get(host).copied();
        let mut first = true;
        let drawn = loop {
            let drawn = {
                let mut composed = self.shared.lock();
                let style = &self.theme.map;
                let icons = match (&layout, folded) {
                    (Some(layout), Some(false)) => {
                        (self.mapping).icons(&mut composed.compositor, layout, scale, style)
                    }
                    // Folded or gone, the map keeps no icons.
                    _ => {
                        self.mapping.icons.sweep(&mut composed.compositor);
                        Default::default()
                    }
                };
                let texture = |surface: &str| {
                    let id = composed.texture_of(surface)?;
                    Some((id, composed.frames.size(id)?))
                };
                let popup = |surface: &str| {
                    let (place, id, size) = composed.popup_of(surface)?;
                    let at =
                        desk_compositor::Rect::new(place.x, place.y, place.width, place.height);
                    Some((at, (id, size)))
                };
                let icon = |window: &str| icons.get(window).copied();
                let map = (layout.as_ref()).map(|layout| draw_map::MapSource {
                    layout,
                    folded: folded.unwrap_or(true),
                    icon: &icon,
                });
                let sources = draw::Sources {
                    scale,
                    page: texture(PAGE),
                    surface: &texture,
                    popup: &popup,
                    web: &web,
                    spread: self.spreading.open.as_ref().map(|s| (s, at)),
                    map,
                };
                let drawn = draw::draw(&mut self.scene, &self.theme, &self.hosted, &sources);
                // What changed until now is in this scene; what changes from here on, the next one's.
                composed.drawn();
                drawn
            };
            // An app's picture of the size its pane is drawn at now waited aside: the scene
            // again, once, with it (ADR 0227).
            let panes = drawn
                .as_ref()
                .map_or_else(|_| Vec::new(), |d| panes_of(d, scale));
            if !(std::mem::take(&mut first) && self.shared.lock().panes_drawn(&panes)) {
                break drawn;
            }
        };
        let drawn = drawn.unwrap_or_else(|why| {
            Channel::Compositor
                .error(format!("the compositor's scene did not build ({why:?})"))
                .say();
            draw::Drawn::default()
        });
        self.a11y_drawn(&drawn);
        self.gestures.buttons = drawn.buttons;
        self.parts = (drawn.parts, drawn.order);
        self.spreading.cards = drawn.cards;
        self.spreading.bar = drawn.bar;
        self.mapping.drawn = drawn.map;
        self.mapping.layout = layout;
        self.gestures.popups.boxes = drawn.popups;
        let own = (drawn.placed.iter())
            .filter_map(|(host, _)| host.strip_prefix(crate::web_host::window_pages::SURFACE))
            .map(str::to_owned)
            .collect();
        // A window took to its own page, or lost it: the plan again, and the scene from it.
        if self.hosted.own_pages(own) {
            let outcome = self.hosted.replan(Instant::now());
            self.carry(outcome);
            self.shared.lock().dirty = true;
        }
        // An app's surface has its first picture: now it may go out of sight (`hosted_unseen.rs`).
        let pictured: Vec<String> = self.shared.lock().surfaces().map(str::to_owned).collect();
        if self.hosted.pictured(pictured) {
            let outcome = self.hosted.replan(Instant::now());
            self.carry(outcome);
        }
        let pictures = crate::frame_trace::on().then(|| {
            let composed = self.shared.lock();
            let size = |s: &str| composed.frames.size(composed.texture_of(s)?);
            let textures = (drawn.placed.iter())
                .filter_map(|(s, _)| Some((s.clone(), size(s)?)))
                .collect();
            let (page, viewport) = (size(PAGE), self.scene.viewport());
            let over = drawn.over.clone();
            crate::frame_trace::Pictures {
                textures,
                page,
                viewport,
                scale,
                over,
            }
        });
        crate::frame_trace::laid_out(self.hosted.plan(), &drawn.placed, pictures.as_ref());
        let live = drawn.placed.iter().map(|(host, _)| host.clone()).collect();
        if let Some(plan) = self.hosted.plan() {
            let placed: Vec<(String, (f32, f32))> = (drawn.placed.into_iter())
                .map(|(host, at)| (host, (at.x, at.y)))
                .collect();
            let free = plan.bars.free;
            let app = App::new(
                (plan.screen.w, plan.screen.h),
                [free.x, free.y, free.w, free.h],
            );
            self.host.placed(&placed, app, Instant::now());
        }
        self.register(drawn.shown, &drawn.pages);
        self.tip_draw();
        // A window's page opened since the last look is laid out and given its focus (ADR 0201).
        self.place_window_pages();
        // Each web view at its box, shown while its app's surface is drawn (ADR 0216).
        self.web_laid_out(&live);
    }
}

/// The app panes `drawn` placed and their sizes in device pixels: no window's own page and no
/// web view, which are drawn by other rules.
fn panes_of(drawn: &draw::Drawn, scale: f32) -> Vec<(String, (u32, u32))> {
    let px = |v: f32| (v * scale).round().max(1.0) as u32;
    (drawn.placed.iter())
        .filter(|(host, _)| !crate::web_host::window_pages::is_window_page(host))
        .filter(|(host, _)| !host.starts_with("web:"))
        .map(|(host, at)| (host.clone(), (px(at.width), px(at.height))))
        .collect()
}

/// The windows of the plan drawn from their own page with a live app pane, as `draw::window`
/// draws them: where a picture of the page of another size leaves each pane (ADR 0233).
fn paned(hosted: &Hosted, scale: f32) -> Vec<Paned> {
    let Some(plan) = hosted.plan() else {
        return Vec::new();
    };
    let live = |app: &Option<String>| {
        let frame = hosted.frame(app.as_deref()?)?;
        // Asleep, stopped, crashed or not answering: nothing to wait for.
        let late = frame.state == desk_wm::FrameState::Late;
        let dead = late || frame.state.away() || hosted.surfaces().dead(&frame.host);
        (!dead).then(|| frame.host.clone())
    };
    (plan.windows.iter())
        .filter(|w| waits_for(w.panes.len()) && !hosted.follows_snap(w))
        .filter_map(|w| {
            let laid = draw::rect(w.rect);
            let placed = if hosted.on_its_way(&w.id) {
                laid
            } else {
                draw::rect(draw::pixels::at_rest(w.rect, scale))
            };
            let panes: Vec<_> = (w.panes.iter())
                .filter_map(|p| Some((live(&p.app)?, draw::rect(p.body).translate(-laid.min()))))
                .collect();
            (!panes.is_empty()).then(|| Paned {
                page: window_pages::surface_of(&w.id),
                placed,
                laid: (laid.width, laid.height),
                corner: hosted.anchor(&w.id),
                panes,
            })
        })
        .collect()
}
