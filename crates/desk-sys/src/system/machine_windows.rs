//! What a Windows computer is and how it is doing (ADR 0795): the edition, version and build from
//! `HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion`, the model and processor from the firmware's
//! names under `HKLM\HARDWARE\DESCRIPTION\System`, the memory from `GlobalMemoryStatusEx` and the
//! time since start from `GetTickCount64`. Windows keeps no load average and no pressure level.
//! The naming rule is public so the tests on every platform read it.

/// The first build of Windows 11, whose `ProductName` still says Windows 10.
const ELEVEN: u32 = 22_000;

/// The edition as people know it: `ProductName`, with Windows 10 read as 11 from its first build.
pub fn edition(product: &str, build: Option<u32>) -> String {
    let product = product.trim();
    match product.strip_prefix("Windows 10") {
        Some(rest) if build.is_some_and(|b| b >= ELEVEN) => format!("Windows 11{rest}"),
        _ if product.is_empty() => "Windows".to_owned(),
        _ => product.to_owned(),
    }
}

#[cfg(windows)]
pub(super) use read::{load, machine, memory};

#[cfg(windows)]
#[allow(unsafe_code)]
mod read {
    use windows::Win32::System::SystemInformation::{
        GetTickCount64, GlobalMemoryStatusEx, MEMORYSTATUSEX,
    };
    use windows_registry::LOCAL_MACHINE;

    use super::edition;
    use crate::Error;
    use crate::system::machine::{Load, Machine, named};

    const CURRENT: &str = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";
    const BIOS: &str = r"HARDWARE\DESCRIPTION\System\BIOS";
    const CPU: &str = r"HARDWARE\DESCRIPTION\System\CentralProcessor\0";

    fn value(path: &str, name: &str) -> Option<String> {
        let key = LOCAL_MACHINE.open(path).ok()?;
        named(&key.get_string(name).ok()?)
    }

    fn status() -> Option<MEMORYSTATUSEX> {
        let mut status = MEMORYSTATUSEX {
            dwLength: u32::try_from(size_of::<MEMORYSTATUSEX>()).ok()?,
            ..Default::default()
        };
        // SAFETY: a struct of our own, its length set, for the call to fill.
        unsafe { GlobalMemoryStatusEx(&mut status) }.ok()?;
        Some(status)
    }

    pub(in crate::system) fn memory() -> Option<u64> {
        status().map(|m| m.ullTotalPhys)
    }

    pub(in crate::system) fn machine() -> Result<Machine, Error> {
        let build = value(CURRENT, "CurrentBuild");
        let number = build.as_deref().and_then(|b| b.parse::<u32>().ok());
        let product = value(CURRENT, "ProductName").unwrap_or_default();
        let mut machine = Machine::of(edition(&product, number));
        machine.version = value(CURRENT, "DisplayVersion");
        let revision = LOCAL_MACHINE
            .open(CURRENT)
            .ok()
            .and_then(|key| key.get_u32("UBR").ok());
        machine.build = match (build, revision) {
            (Some(build), Some(revision)) => Some(format!("{build}.{revision}")),
            (build, _) => build,
        };
        machine.model = value(BIOS, "SystemProductName");
        machine.chip = value(CPU, "ProcessorNameString");
        machine.memory = memory();
        Ok(machine)
    }

    pub(in crate::system) fn load() -> Result<Load, Error> {
        // SAFETY: GetTickCount64 takes nothing.
        let up = unsafe { GetTickCount64() } / 1_000;
        Ok(Load {
            up: Some(up),
            load: None,
            memory_used: status().map(|m| m.ullTotalPhys.saturating_sub(m.ullAvailPhys)),
            pressure: None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_10_from_build_22000_is_windows_11() {
        assert_eq!(edition("Windows 10 Pro", Some(26_100)), "Windows 11 Pro");
        assert_eq!(edition("Windows 10 Pro", Some(19_045)), "Windows 10 Pro");
        assert_eq!(edition("Windows 10 Home", None), "Windows 10 Home");
        assert_eq!(
            edition("Windows Server 2022 Standard", Some(20_348)),
            "Windows Server 2022 Standard"
        );
        assert_eq!(edition("", Some(26_100)), "Windows");
    }
}
