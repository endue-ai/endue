//! desk-core storage for store.get and store.set: one JSON value per caller and key, in one file
//! readable by this user only (mode 0600 on Unix; the profile folder's ACL on Windows), as
//! connector secrets are until Desk uses the OS keychain (ADR 0036). settings.set keeps its values
//! the same way, in a file of its own (`core_settings`).

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

use serde_json::Value;

/// The largest value one key may hold, as serialised JSON.
pub const MAX_VALUE_BYTES: usize = 64 * 1024;

#[derive(Debug, Default)]
pub struct Store {
    path: Option<PathBuf>,
    /// Laid out for a person to read (`settings.json`, ADR 0031) instead of compact.
    pretty: bool,
    data: BTreeMap<String, BTreeMap<String, Value>>,
}

/// Whether `bytes` are a store file: values by caller and then key.
pub(crate) fn readable(bytes: &[u8]) -> bool {
    crate::state_file::json_as::<BTreeMap<String, BTreeMap<String, Value>>>(bytes)
}

impl Store {
    /// A store backed by `path` (loaded now, written on every set that changes a value), or by
    /// memory only.
    pub fn new(path: Option<PathBuf>) -> Self {
        let data = path
            .as_deref()
            .and_then(|p| fs::read_to_string(p).ok())
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        Self {
            path,
            pretty: false,
            data,
        }
    }

    /// A store backed by `path`, a file a person reads too.
    pub fn pretty(path: PathBuf) -> Self {
        Self {
            pretty: true,
            ..Self::new(Some(path))
        }
    }

    pub fn get(&self, caller: &str, key: &str) -> Option<Value> {
        self.data.get(caller)?.get(key).cloned()
    }

    /// Every value as (caller, key, value), by caller and then key.
    pub fn all(&self) -> impl Iterator<Item = (&str, &str, &Value)> {
        self.data.iter().flat_map(|(caller, values)| {
            values
                .iter()
                .map(move |(key, value)| (caller.as_str(), key.as_str(), value))
        })
    }

    /// Set a value. Fails when it is larger than `MAX_VALUE_BYTES`.
    pub fn set(&mut self, caller: &str, key: &str, value: Value) -> Result<(), String> {
        self.set_bounded(caller, key, value, MAX_VALUE_BYTES)
    }

    /// Internal namespaces can have their own aggregate budget, independent of store.set.
    pub(crate) fn set_bounded(
        &mut self,
        caller: &str,
        key: &str,
        value: Value,
        limit: usize,
    ) -> Result<(), String> {
        Self::fits(&value, limit)?;
        self.put(caller, key, value)
    }

    /// Whether `value` is small enough to set under `limit`: its size and the limit when it is not.
    /// That is the caller's to mend, which a file that could not be written is not.
    pub(crate) fn fits(value: &Value, limit: usize) -> Result<(), String> {
        let size = serde_json::to_vec(value).map(|v| v.len()).unwrap_or(0);
        if size > limit {
            return Err(format!("value is {size} bytes; the limit is {limit}"));
        }
        Ok(())
    }

    /// Set a value that fits and save it. When the file could not be written the value is as it
    /// was before, and the error says why.
    pub(crate) fn put(&mut self, caller: &str, key: &str, value: Value) -> Result<(), String> {
        if self.data.get(caller).and_then(|values| values.get(key)) == Some(&value) {
            return Ok(());
        }
        let before = self
            .data
            .entry(caller.to_owned())
            .or_default()
            .insert(key.to_owned(), value);
        if let Err(error) = self.save() {
            let values = self.data.entry(caller.to_owned()).or_default();
            if let Some(before) = before {
                values.insert(key.to_owned(), before);
            } else {
                values.remove(key);
            }
            return Err(error);
        }
        Ok(())
    }

    /// Consume a one-shot setting only after its removal is durable.
    pub(crate) fn take(&mut self, caller: &str, key: &str) -> Result<Option<Value>, String> {
        let Some(value) = self
            .data
            .get_mut(caller)
            .and_then(|values| values.remove(key))
        else {
            return Ok(None);
        };
        if let Err(error) = self.save() {
            self.data
                .entry(caller.to_owned())
                .or_default()
                .insert(key.to_owned(), value);
            return Err(error);
        }
        Ok(Some(value))
    }

    /// Forget every value `caller` kept, in one write: its app was removed.
    pub(crate) fn remove_caller(&mut self, caller: &str) {
        if self.data.remove(caller).is_some() {
            let _ = self.save();
        }
    }

    /// Write the whole file, readable by this user only: apps keep secrets here (secret
    /// variables, tokens, cookies). Through a temp file and a rename, so a crash leaves the old one.
    fn save(&self) -> Result<(), String> {
        let Some(path) = &self.path else {
            return Ok(());
        };
        let bytes = if self.pretty {
            serde_json::to_vec_pretty(&self.data)
        } else {
            serde_json::to_vec(&self.data)
        }
        .map_err(|e| e.to_string())?;
        crate::secrets::write_private(path, &bytes)
            .map_err(|e| format!("could not save {}: {e}", path.display()))
    }
}
