//! A race on a counter.

use std::thread;

static mut COUNTER: u32 = 0;

fn count() {
    for _ in 0..1000 {
        // SAFETY: none. Two threads add to it at once.
        unsafe { COUNTER += 1 };
    }
}

fn main() {
    thread::scope(|scope| {
        scope.spawn(count);
        scope.spawn(count);
    });
}
