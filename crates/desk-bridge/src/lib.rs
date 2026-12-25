//! Rust side of the Desk bridge: the types generated from `specs/bridge`, `specs/app`,
//! `specs/item`, `specs/view`, `specs/connector` and `specs/init`, and the rules of views and
//! manifests that the schemas cannot say.
pub const NAME: &str = env!("CARGO_PKG_NAME");

mod generated;
mod http_names;
mod names;
pub use generated::*;
pub use names::{manifest_problems, view_problems};

/// A call from its JSON.
///
/// It tries hundreds of kinds. Without optimization, as `desk-core` is built for its tests, that keeps
/// 3.3 MB on the stack, more than a thread has. So it is compiled here, where it is optimized, and in a
/// development build a crate above that reads a call with `serde_json::from_value` shares this copy.
pub fn read_request(call: serde_json::Value) -> serde_json::Result<BridgeRequest> {
    serde_json::from_value(call)
}
