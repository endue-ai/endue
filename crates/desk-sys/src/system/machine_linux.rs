//! What a Linux computer is and how it is doing (ADR 0795), from files the kernel and the
//! distribution keep: `/etc/os-release` (else `/usr/lib/os-release`), `/proc/sys/kernel/osrelease`,
//! the firmware's DMI names under `/sys/devices/virtual/dmi/id`, `/proc/cpuinfo`, `/proc/meminfo`,
//! `/proc/uptime` and `/proc/loadavg`. Every path is under a root, `/` on the computer and a
//! folder in the tests; the parsers are public so the tests on every platform read them.

use std::path::Path;

use super::machine::{Load, Machine, named};

/// The fields of an os-release file: `NAME`, `VERSION_ID`, quoted or not.
pub fn os_release(text: &str) -> (Option<String>, Option<String>) {
    let field = |key: &str| {
        text.lines().find_map(|line| {
            let (k, v) = line.split_once('=')?;
            (k.trim() == key).then(|| named(v)).flatten()
        })
    };
    (field("NAME"), field("VERSION_ID"))
}

/// The processor's name and how many logical processors `/proc/cpuinfo` lists: `model name` on
/// x86, `Model` on some ARM boards.
pub fn cpuinfo(text: &str) -> (Option<String>, Option<u32>) {
    let value = |key: &str| {
        text.lines().find_map(|line| {
            let (k, v) = line.split_once(':')?;
            (k.trim() == key).then(|| named(v)).flatten()
        })
    };
    let count = text
        .lines()
        .filter(|line| {
            line.split_once(':')
                .is_some_and(|(k, _)| k.trim() == "processor")
        })
        .count();
    let count = u32::try_from(count).ok().filter(|n| *n > 0);
    (value("model name").or_else(|| value("Model")), count)
}

/// `MemTotal` and `MemAvailable` of `/proc/meminfo`, in bytes.
pub fn meminfo(text: &str) -> (Option<u64>, Option<u64>) {
    let kib = |key: &str| {
        text.lines().find_map(|line| {
            let (k, v) = line.split_once(':')?;
            let number = v.trim().strip_suffix("kB").unwrap_or(v).trim();
            (k == key).then(|| number.parse::<u64>().ok()).flatten()
        })
    };
    let bytes = |key: &str| kib(key).map(|n| n.saturating_mul(1024));
    (bytes("MemTotal"), bytes("MemAvailable"))
}

/// The first number of `/proc/uptime` (seconds since start) or `/proc/loadavg` (the last minute's
/// load), as a float.
pub fn first_number(text: &str) -> Option<f64> {
    let first = text.split_whitespace().next()?;
    first
        .parse::<f64>()
        .ok()
        .filter(|n| n.is_finite() && *n >= 0.0)
}

fn read(root: &Path, path: &str) -> Option<String> {
    std::fs::read_to_string(root.join(path)).ok()
}

/// The memory of the computer under `root`, in bytes.
pub fn memory_from(root: &Path) -> Option<u64> {
    read(root, "proc/meminfo").and_then(|t| meminfo(&t).0)
}

/// What the computer under `root` is.
pub fn machine_from(root: &Path) -> Machine {
    let release = read(root, "etc/os-release").or_else(|| read(root, "usr/lib/os-release"));
    let (name, version) = release.as_deref().map(os_release).unwrap_or_default();
    let mut machine = Machine::of(name.unwrap_or_else(|| "Linux".to_owned()));
    machine.version = version;
    machine.build = read(root, "proc/sys/kernel/osrelease").and_then(|t| named(&t));
    let dmi = |field: &str| read(root, &format!("sys/devices/virtual/dmi/id/{field}"));
    machine.model = dmi("product_name").and_then(|t| named(&t));
    machine.model_id = dmi("product_version").and_then(|t| named(&t));
    let (chip, count) = read(root, "proc/cpuinfo")
        .as_deref()
        .map(cpuinfo)
        .unwrap_or_default();
    machine.chip = chip;
    machine.cores = count.or(machine.cores);
    machine.memory = memory_from(root);
    machine
}

/// How the computer under `root` is doing now.
pub fn load_from(root: &Path) -> Load {
    let (total, available) = read(root, "proc/meminfo")
        .as_deref()
        .map(meminfo)
        .unwrap_or_default();
    let up = read(root, "proc/uptime").as_deref().and_then(first_number);
    Load {
        up: up
            .and_then(|s| std::time::Duration::try_from_secs_f64(s).ok())
            .map(|d| d.as_secs()),
        load: read(root, "proc/loadavg").as_deref().and_then(first_number),
        memory_used: total.zip(available).map(|(t, a)| t.saturating_sub(a)),
        pressure: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn os_release_and_the_processors_read_as_the_files_hold_them() {
        let release = "PRETTY_NAME=\"Ubuntu 24.04.1 LTS\"\nNAME=\"Ubuntu\"\nVERSION_ID=\"24.04\"\n";
        assert_eq!(
            os_release(release),
            (Some("Ubuntu".to_owned()), Some("24.04".to_owned()))
        );
        assert_eq!(os_release("ID=arch\nNAME=Arch Linux\n").1, None);
        let cpus = "processor\t: 0\nmodel name\t: AMD Ryzen 7 7840U\n\nprocessor\t: 1\nmodel name\t: AMD Ryzen 7 7840U\n";
        assert_eq!(
            cpuinfo(cpus),
            (Some("AMD Ryzen 7 7840U".to_owned()), Some(2))
        );
        let board = "processor\t: 0\nprocessor\t: 1\nprocessor\t: 2\nprocessor\t: 3\nModel\t\t: Raspberry Pi 5 Model B Rev 1.0\n";
        assert_eq!(
            cpuinfo(board),
            (Some("Raspberry Pi 5 Model B Rev 1.0".to_owned()), Some(4))
        );
    }

    #[test]
    fn memory_uptime_and_load_read_as_the_kernel_prints_them() {
        let mem = "MemTotal:       32768000 kB\nMemFree:         1000000 kB\nMemAvailable:   16384000 kB\n";
        assert_eq!(
            meminfo(mem),
            (Some(32_768_000 * 1024), Some(16_384_000 * 1024))
        );
        assert_eq!(first_number("12345.67 98765.43\n"), Some(12_345.67));
        assert_eq!(first_number("0.52 0.58 0.59 1/1234 5678\n"), Some(0.52));
        assert_eq!(first_number("nan 1"), None);
        assert_eq!(first_number(""), None);
    }

    #[test]
    fn a_computer_is_read_from_the_files_under_its_root() {
        let root = std::env::temp_dir().join(format!("desk-machine-{}", std::process::id()));
        let put = |path: &str, text: &str| {
            let file = root.join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, text).unwrap();
        };
        put(
            "usr/lib/os-release",
            "NAME=\"Fedora Linux\"\nVERSION_ID=41\n",
        );
        put("proc/sys/kernel/osrelease", "6.11.4-301.fc41.x86_64\n");
        put("sys/devices/virtual/dmi/id/product_name", "21HMCTO1WW\n");
        put(
            "sys/devices/virtual/dmi/id/product_version",
            "ThinkPad X1 Carbon Gen 11\n",
        );
        put(
            "proc/cpuinfo",
            "processor\t: 0\nmodel name\t: Intel(R) Core(TM) i7-1365U\n",
        );
        put(
            "proc/meminfo",
            "MemTotal: 16000000 kB\nMemAvailable: 4000000 kB\n",
        );
        put("proc/uptime", "90061.5 1000.0\n");
        put("proc/loadavg", "1.25 0.80 0.60 2/900 4242\n");

        let machine = machine_from(&root);
        assert_eq!(machine.os, "Fedora Linux");
        assert_eq!(machine.version.as_deref(), Some("41"));
        assert_eq!(machine.build.as_deref(), Some("6.11.4-301.fc41.x86_64"));
        assert_eq!(machine.model.as_deref(), Some("21HMCTO1WW"));
        assert_eq!(
            machine.model_id.as_deref(),
            Some("ThinkPad X1 Carbon Gen 11")
        );
        assert_eq!(machine.chip.as_deref(), Some("Intel(R) Core(TM) i7-1365U"));
        assert_eq!(
            (machine.cores, machine.memory),
            (Some(1), Some(16_000_000 * 1024))
        );

        let load = load_from(&root);
        assert_eq!(load.up, Some(90_061));
        assert_eq!(load.load, Some(1.25));
        assert_eq!(load.memory_used, Some(12_000_000 * 1024));
        assert_eq!(load.pressure, None);

        let empty = machine_from(&root.join("nothing"));
        assert_eq!((empty.os.as_str(), empty.memory), ("Linux", None));
        assert_eq!(load_from(&root.join("nothing")), Load::default());
        let _ = std::fs::remove_dir_all(&root);
    }
}
