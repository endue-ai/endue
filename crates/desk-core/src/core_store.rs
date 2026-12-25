//! The store side of `Core`: store.get and store.set in each caller's own namespace.

use std::path::PathBuf;
use std::sync::MutexGuard;

use desk_bridge::{
    BridgeError, ErrorCode, StoreGetParams, StoreGetResult, StoreSetParams, StoreSetResult,
};

use crate::handler::{Answer, Core, error, json};
use crate::store::{MAX_VALUE_BYTES, Store};

impl Core {
    /// Keep store.set values in `path` (a JSON file in the app's data folder).
    pub fn with_store_file(self, path: PathBuf) -> Self {
        self.screen_state(&path, crate::store::readable);
        *self.kv() = Store::new(Some(path));
        self
    }

    pub(crate) fn store_get(&self, caller: &str, params: StoreGetParams) -> Answer {
        json(StoreGetResult {
            value: self.kv().get(caller, &params.key),
        })
    }

    pub(crate) fn store_set(&self, caller: &str, params: StoreSetParams) -> Answer {
        self.store_set_as(caller, &params.key, params.value)?;
        json(StoreSetResult {})
    }

    /// store.set for `caller`, by the bridge or by an app's own program. A value too large is the
    /// caller's to mend (`invalid_params`); a file that could not be written is not (`io_error`),
    /// and a page then says that the disk is full, not that the request was wrong.
    pub(crate) fn store_set_as(
        &self,
        caller: &str,
        key: &str,
        value: serde_json::Value,
    ) -> Result<(), BridgeError> {
        Store::fits(&value, MAX_VALUE_BYTES).map_err(|why| error(ErrorCode::InvalidParams, why))?;
        self.kv()
            .put(caller, key, value)
            .map_err(|why| error(ErrorCode::IoError, why))
    }

    /// A value in `caller`'s namespace, for the core's own records (a connector's instances).
    pub(crate) fn stored(&self, caller: &str, key: &str) -> Option<serde_json::Value> {
        self.kv().get(caller, key)
    }

    /// Set a value in `caller`'s namespace, as store.set does.
    pub(crate) fn store_put(
        &self,
        caller: &str,
        key: &str,
        value: serde_json::Value,
    ) -> Result<(), String> {
        self.kv().set(caller, key, value)
    }

    /// Forget `caller`'s whole namespace (a removed app's own keys and the core's records of it).
    pub(crate) fn forget_store(&self, caller: &str) {
        self.kv().remove_caller(caller);
    }

    /// The keys `caller` keeps in its store.
    pub(crate) fn store_keys(&self, caller: &str) -> Vec<String> {
        let all = self.kv();
        let keys = all.all().filter(|(owner, _, _)| *owner == caller);
        keys.map(|(_, key, _)| key.to_owned()).collect()
    }

    /// Forget the keys of `caller`'s store that start with `prefix`.
    pub(crate) fn forget_store_keys(&self, caller: &str, prefix: &str) {
        for key in self.store_keys(caller) {
            if key.starts_with(prefix)
                && let Err(why) = self.kv().take(caller, &key)
            {
                eprintln!("desk: {caller} kept {key}: {why}");
            }
        }
    }

    fn kv(&self) -> MutexGuard<'_, Store> {
        self.store
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}
