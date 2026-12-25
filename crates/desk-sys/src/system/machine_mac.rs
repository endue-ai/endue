//! What a Mac is and how it is doing (ADR 0795). The OS's version and build, the model's
//! identifier, the chip, its cores and the memory come from `sysctl`; the model's name, which
//! `sysctl` does not hold, from `system_profiler SPHardwareDataType -json` once, of which only
//! `machine_name` is read (the serial number and the hardware's ids beside it are never kept).
//! The time since start is `kern.boottime`, the load the last minute's average, the memory in use
//! the mach host's page counts as Activity Monitor adds them, and the pressure macOS's own level.
//! The parsers are public so the tests on every platform read them.

use super::machine::{Pressure, named};

/// The program that names the model.
pub const SYSTEM_PROFILER: &str = "/usr/sbin/system_profiler";

/// `system_profiler SPHardwareDataType -json`: the model's name (`MacBook Pro`), nothing else.
pub fn model_name(text: &str) -> Option<String> {
    let json: serde_json::Value = serde_json::from_str(text).ok()?;
    let first = json.get("SPHardwareDataType")?.get(0)?;
    named(first.get("machine_name")?.as_str()?)
}

/// `kern.memorystatus_vm_pressure_level`: 1 normal, 2 warning, 4 critical.
pub fn pressure_of(level: i32) -> Option<Pressure> {
    match level {
        1 => Some(Pressure::Normal),
        2 => Some(Pressure::Warning),
        4 => Some(Pressure::Critical),
        _ => None,
    }
}

/// The mach host's page counts that make up the memory in use.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Pages {
    pub internal: u64,
    pub purgeable: u64,
    pub wired: u64,
    pub compressed: u64,
}

/// The memory in use in bytes, as Activity Monitor counts it: app memory (internal pages that
/// cannot be purged), wired memory and the compressor's pages.
pub fn memory_used(pages: Pages, page_size: u64) -> u64 {
    let app = pages.internal.saturating_sub(pages.purgeable);
    app.saturating_add(pages.wired)
        .saturating_add(pages.compressed)
        .saturating_mul(page_size)
}

#[cfg(target_os = "macos")]
pub(super) use read::{load, machine, memory};

#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
mod read {
    use std::ffi::CString;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

    use super::{Pages, SYSTEM_PROFILER, memory_used, model_name, pressure_of};
    use crate::Error;
    use crate::system::machine::{Load, Machine, named};

    /// The longest `system_profiler` may take before the model goes without its name.
    const PROFILER_LIMIT: Duration = Duration::from_secs(5);

    /// The raw bytes of the sysctl `name`.
    fn bytes(name: &str) -> Option<Vec<u8>> {
        let name = CString::new(name).ok()?;
        let mut size = 0usize;
        // SAFETY: a null buffer asks only for the size, written into `size`.
        let asked = unsafe {
            libc::sysctlbyname(
                name.as_ptr(),
                std::ptr::null_mut(),
                &mut size,
                std::ptr::null_mut(),
                0,
            )
        };
        if asked != 0 || size == 0 {
            return None;
        }
        let mut buffer = vec![0u8; size];
        // SAFETY: the buffer holds `size` bytes, and the call writes at most `size` into it.
        let read = unsafe {
            libc::sysctlbyname(
                name.as_ptr(),
                buffer.as_mut_ptr().cast(),
                &mut size,
                std::ptr::null_mut(),
                0,
            )
        };
        (read == 0).then(|| {
            buffer.truncate(size);
            buffer
        })
    }

    fn text(name: &str) -> Option<String> {
        let raw = bytes(name)?;
        let end = raw.iter().position(|b| *b == 0).unwrap_or(raw.len());
        named(&String::from_utf8_lossy(&raw[..end]))
    }

    /// An integer sysctl of 4 or 8 bytes.
    fn number(name: &str) -> Option<u64> {
        let raw = bytes(name)?;
        match raw.len() {
            4 => Some(u64::from(u32::from_ne_bytes(raw.try_into().ok()?))),
            8 => Some(u64::from_ne_bytes(raw.try_into().ok()?)),
            _ => None,
        }
    }

    fn count(name: &str) -> Option<u32> {
        number(name)
            .and_then(|n| u32::try_from(n).ok())
            .filter(|n| *n > 0)
    }

    /// `system_profiler`'s model name, or none when it fails or takes too long.
    fn profiled_name() -> Option<String> {
        let mut child = Command::new(SYSTEM_PROFILER)
            .args(["SPHardwareDataType", "-json"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        let start = Instant::now();
        loop {
            match child.try_wait() {
                Ok(Some(_)) => break,
                Ok(None) if start.elapsed() < PROFILER_LIMIT => {
                    std::thread::sleep(Duration::from_millis(20));
                }
                _ => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return None;
                }
            }
        }
        let output = child.wait_with_output().ok()?;
        model_name(&String::from_utf8_lossy(&output.stdout))
    }

    pub(in crate::system) fn memory() -> Option<u64> {
        number("hw.memsize")
    }

    pub(in crate::system) fn machine() -> Result<Machine, Error> {
        let mut machine = Machine::of("macOS");
        machine.version = text("kern.osproductversion");
        machine.build = text("kern.osversion");
        machine.model_id = text("hw.model");
        machine.model = profiled_name();
        machine.chip = text("machdep.cpu.brand_string");
        machine.cores = count("hw.logicalcpu").or(machine.cores);
        let performance = count("hw.perflevel0.logicalcpu");
        let efficiency = count("hw.perflevel1.logicalcpu");
        if performance.is_some() && efficiency.is_some() {
            (machine.performance_cores, machine.efficiency_cores) = (performance, efficiency);
        }
        machine.memory = memory();
        Ok(machine)
    }

    /// Seconds since `kern.boottime`, a `struct timeval`.
    fn up() -> Option<u64> {
        let raw = bytes("kern.boottime")?;
        let seconds = raw.get(..8)?.try_into().ok().map(i64::from_ne_bytes)?;
        let booted = UNIX_EPOCH + Duration::from_secs(u64::try_from(seconds).ok()?);
        SystemTime::now()
            .duration_since(booted)
            .ok()
            .map(|d| d.as_secs())
    }

    fn load_average() -> Option<f64> {
        let mut loads = [0f64; 1];
        // SAFETY: the array has room for the one average asked for.
        let filled = unsafe { libc::getloadavg(loads.as_mut_ptr(), 1) };
        (filled == 1).then_some(loads[0]).filter(|l| l.is_finite())
    }

    /// The mach host's page counts, through the host port the process holds once.
    #[allow(deprecated)]
    fn pages() -> Option<(Pages, u64)> {
        static HOST: std::sync::OnceLock<libc::mach_port_t> = std::sync::OnceLock::new();
        // SAFETY: mach_host_self takes nothing and answers the host's port name.
        let host = *HOST.get_or_init(|| unsafe { libc::mach_host_self() });
        // SAFETY: a zeroed plain struct the call fills, with its size in `count` as mach wants it.
        let mut stats: libc::vm_statistics64 = unsafe { std::mem::zeroed() };
        let mut count = libc::HOST_VM_INFO64_COUNT;
        let done = unsafe {
            libc::host_statistics64(
                host,
                libc::HOST_VM_INFO64,
                (&raw mut stats).cast(),
                &mut count,
            )
        };
        if done != libc::KERN_SUCCESS {
            return None;
        }
        let page_size = number("hw.pagesize")?;
        let pages = Pages {
            internal: u64::from(stats.internal_page_count),
            purgeable: u64::from(stats.purgeable_count),
            wired: u64::from(stats.wire_count),
            compressed: u64::from(stats.compressor_page_count),
        };
        Some((pages, page_size))
    }

    pub(in crate::system) fn load() -> Result<Load, Error> {
        let level =
            number("kern.memorystatus_vm_pressure_level").and_then(|n| i32::try_from(n).ok());
        Ok(Load {
            up: up(),
            load: load_average(),
            memory_used: pages().map(|(pages, size)| memory_used(pages, size)),
            pressure: level.and_then(pressure_of),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_models_name_is_read_from_system_profiler() {
        let printed = r#"{ "SPHardwareDataType" : [ { "_name" : "hardware_overview",
            "chip_type" : "Apple M4 Max", "machine_model" : "Mac16,6",
            "machine_name" : "MacBook Pro", "physical_memory" : "48 GB",
            "serial_number" : "XXXXXXXXXX" } ] }"#;
        assert_eq!(model_name(printed), Some("MacBook Pro".to_owned()));
        assert_eq!(model_name("{}"), None);
        assert_eq!(model_name("not json"), None);
    }

    #[test]
    fn memory_in_use_adds_app_wired_and_compressed_pages() {
        let pages = Pages {
            internal: 1_000,
            purgeable: 100,
            wired: 200,
            compressed: 50,
        };
        assert_eq!(memory_used(pages, 16_384), 1_150 * 16_384);
        let odd = Pages {
            purgeable: 5,
            ..Pages::default()
        };
        assert_eq!(memory_used(odd, 4_096), 0);
        assert_eq!(pressure_of(1), Some(Pressure::Normal));
        assert_eq!(pressure_of(4), Some(Pressure::Critical));
        assert_eq!(pressure_of(0), None);
    }
}
