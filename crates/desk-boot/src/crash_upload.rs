//! Crash reports and endue (ADR 0826). What the computer is goes into every report: read once after
//! start (desk-sys's `machine`, ADR 0795), with what changes (memory in use, uptime, load, free
//! space) read again as each report is written. Once the person allowed it on the crash card, a
//! round posts the reports in the outbox to the platform's `/api/v1/crash-reports`
//! (`specs/crash/v0`): at start, after a report from the window and when the person allows it.
//! One round at a time; without that answer nothing is posted.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_core::account::AccountOptions;
use desk_crash::{Context, Crashes, Device, ENDPOINT, Sent};
use desk_sys::net::{Method, Request, fetch};
use serde_json::Value;

use crate::report::Channel;

/// How long one post may take, redirects included.
const TIMEOUT: Duration = Duration::from_secs(20);

/// What the computer is, with what changes as it is now.
pub fn device() -> Device {
    let mut device = Device::default();
    if let Ok(machine) = desk_sys::system::os().machine() {
        device.os_name = Some(machine.os);
        device.os_version = machine.version;
        device.os_build = machine.build;
        device.model = machine.model;
        device.model_id = machine.model_id;
        device.chip = machine.chip;
        device.cores = machine.cores;
        device.performance_cores = machine.performance_cores;
        device.efficiency_cores = machine.efficiency_cores;
        device.memory = machine.memory;
    }
    live(&mut device);
    device
}

/// Memory in use, uptime, load and free space as they are now, where the OS tells them.
pub fn live(device: &mut Device) {
    let system = desk_sys::system::os();
    if let Ok(load) = system.load() {
        device.memory_used = load.memory_used;
        device.memory_pressure = load.pressure.map(|p| p.name().to_owned());
        device.uptime = load.up;
        device.load = load.load;
    }
    if let Ok(disk) = system.disk() {
        device.disk_free = Some(disk.free);
        device.disk_total = Some(disk.total);
    }
}

/// Read the computer into `context` on a thread of its own, so the start does not wait for it.
pub fn read_device(context: &Arc<Context>) {
    context.set_live(live);
    let context = Arc::clone(context);
    let _ = std::thread::Builder::new()
        .name("desk-crash-device".to_owned())
        .spawn(move || {
            if !context.has_device() {
                context.set_device(device());
            }
        });
}

/// Where the platform at `platform` (`DESK_ENDUE_PLATFORM_URL`, endue's otherwise) takes reports.
pub fn endpoint(platform: &str) -> String {
    format!("{}{ENDPOINT}", platform.trim_end_matches('/'))
}

/// The platform this desk talks to, as the account does.
pub fn platform_endpoint() -> String {
    endpoint(&AccountOptions::from_env().platform_url)
}

/// Post one body to `url`: the status the platform answered, or why it could not be reached. The
/// call reaches only the host `url` names.
pub fn post(url: &str, body: &Value) -> Result<u16, String> {
    let headers = BTreeMap::from([
        ("accept".to_owned(), "application/json".to_owned()),
        ("content-type".to_owned(), "application/json".to_owned()),
    ]);
    let request = Request {
        url: url.to_owned(),
        method: Method::Post,
        headers,
        body: Some(body.to_string().into_bytes()),
        timeout: Some(TIMEOUT),
        allowed_hosts: vec![host(url).to_owned()],
    };
    fetch(&request).map(|r| r.status).map_err(|e| e.message)
}

/// The host of an http(s) URL, without its port or user.
fn host(url: &str) -> &str {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    let authority = rest.split(['/', '?', '#']).next().unwrap_or(rest);
    let authority = authority.rsplit_once('@').map_or(authority, |(_, h)| h);
    authority.split(':').next().unwrap_or(authority)
}

/// Send the outbox to `url` on a thread of its own, when the person allowed it; a round already
/// going finishes first, so no report is posted twice at once.
pub fn send_pending(crashes: &Crashes, url: &str) {
    if !crashes.upload().is_on() {
        return;
    }
    static ROUND: Mutex<()> = Mutex::new(());
    let (crashes, url) = (crashes.clone(), url.to_owned());
    let _ = std::thread::Builder::new()
        .name("desk-crash-upload".to_owned())
        .spawn(move || {
            let _round = ROUND.lock();
            let round = crashes.send_all(|body| post(&url, body));
            if round != Sent::default() {
                let said = format!(
                    "crash reports: {} sent to endue, {} refused, {} waiting",
                    round.sent, round.refused, round.waiting
                );
                Channel::Boot.info(said).say();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_endpoint_is_under_the_platform_the_desk_talks_to() {
        assert_eq!(
            endpoint("https://platform.endue.ai"),
            "https://platform.endue.ai/api/v1/crash-reports"
        );
        assert_eq!(
            endpoint("https://platform.dev.endue.ai/"),
            "https://platform.dev.endue.ai/api/v1/crash-reports"
        );
    }

    #[test]
    fn a_post_reaches_only_the_host_its_url_names() {
        assert_eq!(
            host("https://platform.endue.ai/api/v1/x"),
            "platform.endue.ai"
        );
        assert_eq!(host("http://127.0.0.1:8788/api"), "127.0.0.1");
        assert_eq!(
            host("https://u@platform.endue.ai:443/a"),
            "platform.endue.ai"
        );
    }

    #[test]
    fn the_device_names_the_architecture_independent_fields_it_can_read() {
        let device = device();
        // Every OS this builds for tells the free space of the home folder's disk.
        assert!(device.disk_total.is_some_and(|total| total > 0));
        let json = serde_json::to_value(&device).unwrap();
        for private in ["name", "hostname", "serial", "user"] {
            assert!(json.get(private).is_none(), "{private}");
        }
    }
}
