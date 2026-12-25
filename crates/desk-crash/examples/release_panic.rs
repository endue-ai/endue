//! Panics in a function with a name: `tests/release_backtrace.rs` builds it as a release is built,
//! and reads the report it leaves in the data folder named by its argument.

use std::sync::Arc;

fn main() {
    let data = std::env::args_os().nth(1).expect("the data folder");
    let context = desk_crash::Context::new("0.0.0", None, None);
    desk_crash::install_hook(data.into(), Arc::new(context));
    the_function_that_panics();
}

#[inline(never)]
fn the_function_that_panics() {
    panic!("a crash on purpose");
}
