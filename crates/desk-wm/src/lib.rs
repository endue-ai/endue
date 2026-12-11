//! The desk's window manager as a model (#53, ADR 0140): ported from the web runtime
//! (`packages/runtime/src/surface`, `arrange`, `shell`, `desktops`, `buffers.ts`) with the same
//! behaviour and numbers. Plain data in, plain data out (`serde` types); no clock, no I/O and no
//! rendering, so the compositor, the core and the tests drive it alike. Each module names the TS
//! module it ports.
//!
//! - `types`: the shared data (rects, placements, fills, tabs, keys).
//! - `geometry`, `coordinates`, `clearance`: the reference frame, the free area, normal and
//!   floating windows' spaces, a filled window's title clear of the top chips.
//! - `snap`, `settle`, `fill`: 8-way snap (ADR 0128), the glide into a part, filling and coming
//!   back; `magnet`: edges pulled flush with a neighbour's or the area's while dragging.
//! - `tiling`, `arrange`: slots for unplaced windows (ADR 0040), tile and cascade (ADR 0116).
//! - `hints`: what an app's manifest asks of its window: first size, smallest size, fixed (ADR
//!   0226).
//! - `spread`: the spread's places, poses and model, and its motions on the caller's clock (ADR
//!   0116).
//! - `cover`, `placed`: which apps are out of sight (ADR 0070) and which a layout places.
//! - `reach`: a window's title bar kept within reach of the pointer after a drop or a move.
//! - `pan`, `zoom`, `minimap`: the canvas pan, its zoom (ADR 0550) and the canvas map (ADR 0082).
//! - `tabs`: a window's tabs (ADR 0270): adding, closing, and what kind a window takes; `desktops`,
//!   `migrate`: the named list of desktops (ADR 0117) and what profiles and sessions stored;
//!   `layout`: a desktop's layout and the profile's saved ones; `drawer`, `buffers`: the drawer's
//!   items and the buffer list.
//! - `desk`: one `Desk` state holding all of it, its operations, and the `Arranger` (tile and
//!   cascade, ADR 0116); `snapshot`: what `desk.windows.list` answers, as the contract's
//!   `BrainDesk` (specs/bridge/v0, #82).
//! - `host`: what the compositor draws for the desktop in front (#81): the bars' bands and the free
//!   area, each window at its rectangle with the tab it shows, the live budget, and the surfaces'
//!   lifecycle steps.
//! - `interact`: dragging, resizing, snapping, the pan and the window commands on the compositor's
//!   input (#80), and what the runtime takes back from them.

#![cfg_attr(not(test), warn(clippy::cast_possible_truncation))]
#![cfg_attr(not(test), warn(clippy::cast_possible_wrap, clippy::cast_sign_loss))]

pub mod arrange;
pub mod buffers;
pub mod clearance;
pub mod coordinates;
pub mod cover;
pub mod desk;
pub mod desktops;
pub mod drawer;
pub mod edits;
pub mod fill;
pub mod geometry;
pub mod hints;
pub mod host;
pub mod interact;
pub mod layout;
pub mod magnet;
mod math;
pub mod migrate;
pub mod minimap;
pub mod pan;
pub mod pixels;
pub mod placed;
pub mod reach;
pub mod settle;
pub mod snap;
pub mod snapshot;
pub mod spread;
pub mod tabs;
pub mod tiling;
pub mod types;
pub mod undo;
pub mod view;
pub mod window_key;
pub mod zoom;

pub use arrange::{
    GridShape, TARGET_ASPECT, arrange_area, cascade_rects, cascade_size, grid_shape, row_sizes,
    tile_rects,
};
pub use clearance::{TitleClearance, TopChrome, title_clearance};
pub use coordinates::{ORIGIN, is_floating, screen_rect, seen_rect, stored_rect};
pub use cover::{covered_apps, covered_apps_zoomed, z_of};
pub use desk::{
    ArrangeKind, Arranged, Arranger, Desk, InUse, Kept, Moved, OnRemove, Removal, Restored,
    default_placement,
};
pub use desktops::{Desktop, DesktopId, DesktopRef};
pub use drawer::{DrawerItem, DrawerKind};
pub use fill::{
    fill_with, own_floating, snap_rect, toggle_floating, toggle_maximize, unfilled, unfilled_at,
};
pub use geometry::{
    BELOW_ERIS, DOCK_BAND, FREE, MIN, REF, SAFE, clamp_rect, free_area, free_top, from_screen,
    screen_area, to_screen,
};
pub use hints::WindowHints;
pub use host::{
    Bars, Decision, FrameDoc, FrameState, HostPane, HostWindow, Laid, LiveBudget, OutWindow,
    PageShown, Places, Plan, Seat, Step, Surfaces,
};
pub use layout::{DesktopLayout, Saved, Visible};
pub use magnet::MAGNET;
pub use minimap::{
    Fit, MAP, MAP_LEAST, MAP_MOST, MapDrag, MapEdges, fill_in_sight, fit_world, map_resized,
    map_shows, map_size, pan_by_key, pan_centred_on, pan_moved_by, to_map, to_world, view_rect,
    world_of,
};
pub use pan::{
    EXTENT, LATCH_MS, LATCH_SLOP, PanDrag, PanTarget, WheelLatch, WheelMode, bounded, drag_pans,
    hint_shows, reset_shows, wheel_pan, wheel_pans,
};
pub use placed::{APP_VIEW, placed_apps, resolve_view, shown_apps};
pub use reach::{GRAB, top_within_reach, within_reach};
pub use settle::{Glided, SETTLE_MS, Settle, SettleKind};
pub use snap::{Aim, CORNER, Halves, Rows, SNAP, SNAP_TOP, fill_rect, halves, rows, snap_for};
pub use snapshot::{Frame, Seen, Told, Unseen};
pub use spread::drawn::{GROW, LIFT, drawn_box, fitted_stage, lifted_box};
pub use spread::model::{Move, SpreadAction, SpreadModel};
pub use spread::pose::{Camera, IDENTITY, Pose, ZOOM_MAX, ZOOM_MIN, mix};
pub use spread::run::{Durations, Ending, Spread, SpreadFrame};
pub use spread::slots::{
    DEPTH, SPREAD_INSET, Slot, TURN, fan_rows, flat_slots, spread_slots, spread_stage,
};
pub use spread::windows::{SpreadWindow, asleep, spread_order};
pub use tiling::{CASCADE, GAP, PAGE, free_slot, slot_rect, slot_rect_in, slot_size, slot_windows};
pub use types::*;
pub use view::{Shown, View};
pub use window_key::app_of;
pub use zoom::{
    UNZOOMED, ZOOM_LEAST, ZOOM_MOST, bounded_zoom, in_sight, pan_zoomed_at, unzoomed, wheel_factor,
    zoom_stepped, zoomed,
};
