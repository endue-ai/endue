//! A crash report from a release build names the function that panicked (#919, ADR 0451), which the
//! release profile could take from it: stripped symbols leave the names out.

use std::path::Path;
use std::process::Command;

use desk_crash::Crashes;

#[test]
fn a_release_builds_report_names_the_function_that_panicked() {
    // A target folder of its own: this waits for no other release build.
    let target = Path::new(env!("CARGO_TARGET_TMPDIR")).join("release-backtrace");
    let data = target.join("data");
    let _ = std::fs::remove_dir_all(&data);
    let output = Command::new(env!("CARGO"))
        .args(["run", "--release", "--quiet", "-p", "desk-crash"])
        .args(["--example", "release_panic", "--target-dir"])
        .arg(&target)
        .arg("--")
        .arg(&data)
        .output()
        .unwrap();

    let (_, report) = Crashes::in_data(&data)
        .newest()
        .unwrap_or_else(|| panic!("no report: {}", String::from_utf8_lossy(&output.stderr)));
    let backtrace = report["backtrace"].as_array().unwrap();
    assert!(
        backtrace
            .iter()
            .any(|line| line.as_str().unwrap().contains("the_function_that_panics")),
        "the release profile took the names from {report:#}"
    );
}
