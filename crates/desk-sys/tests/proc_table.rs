//! The OS process table (#869): on macOS and Linux it holds this test's own process with its
//! parent and working folder, and a child the test started; elsewhere it answers `unsupported`.

#[cfg(any(target_os = "linux", target_os = "macos"))]
#[test]
fn the_table_names_this_process_its_parent_and_its_folder() {
    use std::process::{Command, Stdio};

    let mut child = Command::new("/bin/sleep")
        .arg("30")
        .stdin(Stdio::null())
        .spawn()
        .expect("sleep starts");
    let table = desk_sys::proc::table().expect("the table is read");
    let _ = child.kill();
    let _ = child.wait();

    let me = std::process::id();
    let mine = table
        .iter()
        .find(|p| p.pid == me)
        .expect("this process is listed");
    assert_eq!(mine.parent, Some(std::os::unix::process::parent_id()));
    let here = std::env::current_dir().unwrap().canonicalize().unwrap();
    let cwd = mine.cwd.as_deref().map(|c| c.canonicalize().unwrap());
    assert_eq!(cwd.as_deref(), Some(here.as_path()));
    assert!(mine.executable.is_some(), "its program is named");

    let started = table
        .iter()
        .find(|p| p.pid == child.id())
        .expect("the child is listed");
    assert_eq!(started.parent, Some(me));
    assert!(started.runs("sleep"), "{started:?}");
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
#[test]
fn the_table_names_this_process_its_parent_and_its_folder() {
    let err = desk_sys::proc::table().unwrap_err();
    assert_eq!(err.code, desk_sys::ErrorCode::Unsupported);
}
