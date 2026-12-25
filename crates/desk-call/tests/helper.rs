//! Her voice's process as the desk runs it (ADR 0966), with a shell in its place.
#![cfg(unix)]

use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use desk_call::Helper;
use desk_sys::audio::speaker::OutputDevice;

fn helper(script: String) -> Helper {
    Helper::new(Box::new(move || {
        let mut command = Command::new("/bin/sh");
        command.args(["-c", &script]);
        Ok(command)
    }))
}

#[test]
fn it_is_fed_at_its_own_rate_and_ends_with_its_input() {
    let file = std::env::temp_dir().join(format!("desk-call-voice-{}", std::process::id()));
    let helper = helper(format!("echo 8000; cat > '{}'", file.display()));
    helper.open().unwrap();
    let pulled = Arc::new(AtomicU32::new(0));
    let count = Arc::clone(&pulled);
    let pull = move |out: &mut [f32]| {
        out.fill(0.5);
        count.fetch_add(u32::try_from(out.len()).unwrap(), Ordering::Relaxed);
    };
    let began = Instant::now();
    let (handle, rate) = OutputDevice::open(&helper, Box::new(pull)).unwrap();
    assert_eq!(rate, 8_000);
    std::thread::sleep(Duration::from_millis(300));
    drop(handle);
    let most = began.elapsed().as_secs_f64() * 8_000.0;
    let sent = f64::from(pulled.load(Ordering::Relaxed));
    // A stalled machine lets some go, and never sends ahead of time.
    assert!(sent > 0.0 && sent <= most, "{sent} of {most}");
    helper.close();
    let bytes = std::fs::read(&file).unwrap();
    std::fs::remove_file(&file).unwrap();
    assert_eq!(bytes.len(), pulled.load(Ordering::Relaxed) as usize * 4);
    assert_eq!(bytes[..4], 0.5_f32.to_le_bytes());
    // Closed, it plays nothing.
    assert!(OutputDevice::open(&helper, Box::new(|_| {})).is_err());
}

#[test]
fn one_that_is_not_ready_or_says_no_rate_is_an_error() {
    assert!(helper("exit 1".to_owned()).open().is_err());
    assert!(helper("echo no".to_owned()).open().is_err());
    let missing = Helper::new(Box::new(|| Ok(Command::new("/no/such/program"))));
    assert!(missing.open().is_err());
}

#[test]
fn one_that_dies_in_a_call_is_no_crash_and_opens_again() {
    let helper = helper("echo 48000; head -c 400 > /dev/null".to_owned());
    helper.open().unwrap();
    let opened = OutputDevice::open(&helper, Box::new(|out| out.fill(0.0)));
    std::thread::sleep(Duration::from_millis(100));
    drop(opened);
    helper.open().unwrap();
    helper.close();
    helper.close();
}
