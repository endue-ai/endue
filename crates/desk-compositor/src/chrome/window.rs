//! A window's chrome: its frame, the title bar's divider, its title and an optional subtitle. The
//! window in use stands out among the others (#1015): its frame casts the theme's large shadow and
//! its title keeps the text colour, while every other window keeps the medium shadow and mutes its
//! title. Nothing is faded with opacity, and the border is the frame's focused colour as before.

use super::{Chrome, Role, WindowChrome};
use crate::node::{GroupNode, Node, NodeId, RectNode};
use crate::scene::{Scene, SceneError};
use crate::text::TextNode;
use crate::types::{Rect, Stroke};

impl Chrome {
    /// A window whose frame is `rect` (in `parent`'s units): a group at its corner holding the
    /// frame, the title bar's divider, the title and an optional subtitle.
    pub fn window(
        &mut self,
        scene: &mut Scene,
        parent: NodeId,
        rect: Rect,
        title: &str,
        subtitle: Option<&str>,
        focused: bool,
    ) -> Result<WindowChrome, SceneError> {
        let group = scene.insert(parent, GroupNode::translated(rect.x, rect.y))?;
        let base = Rect::new(0.0, 0.0, rect.width, rect.height);
        let frame = self.add(scene, group, Role::WindowFrame { focused }, base, "")?;
        let divider = self.add(scene, group, Role::TitleDivider, base, "")?;
        let role = Role::Title {
            subtitled: subtitle.is_some(),
            focused,
        };
        let title = self.add(scene, group, role, base, title)?;
        let subtitle = match subtitle {
            Some(text) => Some(self.add(scene, group, Role::Subtitle, base, text)?),
            None => None,
        };
        let w = &self.theme.window;
        let content = Rect::new(
            w.border_width,
            w.title_height,
            (rect.width - 2.0 * w.border_width).max(0.0),
            (rect.height - w.title_height - w.border_width).max(0.0),
        );
        Ok(WindowChrome {
            group,
            frame,
            divider,
            title,
            subtitle,
            content,
        })
    }

    /// Keep a window's title clear of what floats over its title bar: at least `start` px from its
    /// left edge and `end` from its right (a filled window under the top chips, ADR 0132).
    pub fn clear_title(
        &mut self,
        scene: &mut Scene,
        window: &WindowChrome,
        start: f32,
        end: f32,
    ) -> Result<(), SceneError> {
        let pad = self.theme.window.padding;
        let whole = self.part_mut(window.frame)?.base;
        let left = (start - pad).max(0.0);
        let right = (end - pad).max(0.0);
        let base = Rect::new(
            whole.x + left,
            whole.y,
            (whole.width - left - right).max(0.0),
            whole.height,
        );
        for node in std::iter::once(window.title).chain(window.subtitle) {
            let part = self.part_mut(node)?;
            part.base = base;
            let part = part.clone();
            self.restyle(scene, &part)?;
        }
        Ok(())
    }

    /// Show a window in use or not: its frame's border and shadow, and its title's colour.
    pub fn set_focused(
        &mut self,
        scene: &mut Scene,
        window: &WindowChrome,
        focused: bool,
    ) -> Result<(), SceneError> {
        for node in [window.frame, window.title] {
            let part = self.part_mut(node)?;
            part.role = match part.role {
                Role::Title { subtitled, .. } => Role::Title { subtitled, focused },
                _ => Role::WindowFrame { focused },
            };
            let part = part.clone();
            self.restyle(scene, &part)?;
        }
        Ok(())
    }

    /// A window's frame: its border, and the large shadow while it is in use.
    pub(super) fn frame_node(&self, base: Rect, focused: bool) -> Node {
        let w = &self.theme.window;
        RectNode {
            stroke: Some(Stroke {
                width: w.border_width,
                color: if focused { w.border_focused } else { w.border },
            }),
            radius: w.radius,
            shadow: if focused { w.shadow_focused } else { w.shadow },
            ..RectNode::new(base, w.fill)
        }
        .into()
    }

    /// The line under the title bar.
    pub(super) fn divider_node(&self, base: Rect) -> Node {
        let w = &self.theme.window;
        let y = base.y + w.title_height - 1.0;
        let rect = Rect::new(
            base.x + w.border_width,
            y,
            base.width - 2.0 * w.border_width,
            1.0,
        );
        RectNode::new(rect, w.divider).into()
    }

    /// The title, in the text colour while the window is in use and muted while it is not; it
    /// leaves the bar's last two fifths to a subtitle.
    pub(super) fn title_node(
        &self,
        base: Rect,
        text: &str,
        subtitled: bool,
        focused: bool,
    ) -> Node {
        let w = &self.theme.window;
        let room = base.width - 2.0 * w.padding;
        let width = if subtitled { room * 0.6 } else { room };
        let rect = Rect::new(base.x + w.padding, base.y, width.max(0.0), w.title_height);
        let style = if focused { &w.title } else { &w.title_muted };
        TextNode::new(rect, text, style.clone()).into()
    }

    /// The subtitle, after the title.
    pub(super) fn subtitle_node(&self, base: Rect, text: &str) -> Node {
        let w = &self.theme.window;
        let room = base.width - 2.0 * w.padding;
        let x = base.x + w.padding + room * 0.6 + 8.0;
        let rect = Rect::new(x, base.y, (room * 0.4 - 8.0).max(0.0), w.title_height);
        TextNode::new(rect, text, w.subtitle.clone()).into()
    }
}
