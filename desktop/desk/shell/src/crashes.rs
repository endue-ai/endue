//! Which app lost its renderer (#44). Every app surface is an off-screen browser of its own
//! (#52), so its `OnRenderProcessTerminated` names it: the compositor window turns the surface's
//! `died` into `desk://frame-crashed` for its app, and the runtime recovers the window. Stage 1's
//! windowed desk watched the main browser's frame targets over DevTools instead; that watch went
//! with it (#83).

/// The event the page hears, with `{ app }`.
pub const CRASHED: &str = "desk://frame-crashed";
