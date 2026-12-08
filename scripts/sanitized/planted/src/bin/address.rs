//! A read of freed memory.

fn main() {
    let number = Box::into_raw(Box::new(1));
    // SAFETY: none. The box is freed before it is read.
    let read = unsafe {
        drop(Box::from_raw(number));
        *number
    };
    println!("{read}");
}
