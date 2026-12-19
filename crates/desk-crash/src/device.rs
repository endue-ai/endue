//! What a report says about the computer (ADR 0826): the OS and its version, the model, the chip,
//! its cores, the memory installed and in use, the time since the computer started, its load and
//! the free space on the home folder's disk. Only what any computer of the same model and setup
//! would answer (ADR 0795): never its name, a serial number, a hardware id, an address or the
//! person's account. The crate reads none of it: the app hands it over ([`Context::set_device`],
//! [`Context::set_live`]), so the crate stays without the OS's calls.
//!
//! [`Context::set_device`]: crate::Context::set_device
//! [`Context::set_live`]: crate::Context::set_live

use serde::{Deserialize, Serialize};

/// The computer a report was written on. Every field is optional: an OS that does not tell one
/// leaves it out.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    /// The OS by its name (`macOS`, `Windows 11`, `Ubuntu`), its version and its build.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub os_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub os_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub os_build: Option<String>,
    /// The model as its maker names it (`Mac Studio`) and its identifier (`Mac14,14`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_id: Option<String>,
    /// The chip or processor (`Apple M2 Ultra`) and its cores.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chip: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cores: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub performance_cores: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub efficiency_cores: Option<u32>,
    /// The memory installed and in use, in bytes, and how hard it is pressed (`normal`,
    /// `warning`, `critical`) where the OS tells it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub memory: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub memory_used: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub memory_pressure: Option<String>,
    /// Seconds since the computer started, and the processes waiting to run over the last minute.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uptime: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub load: Option<f64>,
    /// The free and whole space of the disk that holds the home folder, in bytes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disk_free: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disk_total: Option<u64>,
}

/// What reads the fields that change (memory in use, uptime, load, free space) into a device, as
/// a report is written: a plain function, so the panic hook can call it without taking a lock.
pub type Live = fn(&mut Device);
