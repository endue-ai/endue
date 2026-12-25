//! A signed app market on the core's side (ADR 0836): its index and its withdrawn list read only
//! as their signatures allow, the last time accepted from each market kept so an older file is
//! refused, a file dated more than a day ahead of this computer's clock refused too (ADR 0915), the
//! last good copy kept for when the market cannot be reached, withdrawn versions turned off and
//! named, and a market install's folder checked against the hash it landed with.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use desk_bridge::{AppChange, MarketIndex, MarketWithdrawn};
use desk_update::verify::sha256_hex;

use crate::core_market::{folder_hash, resolve};
use crate::handler::Core;
use crate::market_sign::{SignedMarket, Withdrawn, ahead, check, read_withdrawn, signed_for};
use crate::marketplace::{RECORDS, Record, read_index};

/// Where the signed markets' state lives in the market folder: hidden, so never an app.
const SIGNED: &str = "signed";

impl Core {
    /// Read the signed markets in `markets` instead of the ones this build ships (tests).
    pub fn with_signed_markets(mut self, markets: Vec<SignedMarket>) -> Self {
        self.market.signed = markets;
        self
    }

    /// List the app market at `index` after `desk.market.indexes` (a development build's
    /// `DESK_APP_MARKET`); none lists only what the settings name.
    pub fn with_app_market(mut self, index: Option<String>) -> Self {
        self.market.app_market = index;
        self
    }

    /// The signed market `url` belongs to, if any.
    pub(crate) fn signed_market(&self, url: &str) -> Option<SignedMarket> {
        signed_for(&self.market.signed, url).cloned()
    }

    /// A signed market's index, read only as its signature allows, and what the desk did about the
    /// versions the market withdrew. Entries whose bundle is withdrawn are left out.
    pub(crate) fn read_signed_index(
        &self,
        url: &str,
        market: &SignedMarket,
    ) -> Result<(MarketIndex, Vec<String>), String> {
        let (bytes, note) = self.signed_file(url, "index.json", market)?;
        let (mut index, left_out) = read_index(&bytes)?;
        let mut notes: Vec<String> = note.into_iter().chain(left_out).collect();
        let withdrawn =
            match self.signed_file(&resolve(url, "withdrawn.json"), "withdrawn.json", market) {
                Ok((bytes, note)) => {
                    notes.extend(note);
                    read_withdrawn(&bytes).unwrap_or_else(|why| {
                        notes.push(format!("its withdrawn list cannot be read: {why}"));
                        Withdrawn::default()
                    })
                }
                Err(why) => {
                    notes.push(format!("its withdrawn list cannot be read: {why}"));
                    Withdrawn::default()
                }
            };
        index
            .entries
            .retain(|e| withdrawn.find(&e.sha256).is_none());
        notes.extend(self.apply_withdrawn(url, &withdrawn));
        // Never a withdrawn version to go back to (ADR 0912).
        self.drop_withdrawn_previous(url, &withdrawn);
        Ok((index, notes))
    }

    /// A signed market's withdrawn list at `url`, checked, or the copy it last served; none when
    /// neither can be read.
    pub(crate) fn read_withdrawn_list(
        &self,
        url: &str,
        market: &SignedMarket,
    ) -> Option<Withdrawn> {
        let (bytes, _) = self.signed_file(url, "withdrawn.json", market).ok()?;
        read_withdrawn(&bytes).ok()
    }

    /// The bytes of a signed market's `file` at `url`, checked (ADR 0836). When the market cannot be
    /// reached, the copy it last served, checked again. A file dated more than a day ahead of this
    /// computer's clock is refused, and the copy read before serves with a note why (ADR 0915).
    fn signed_file(
        &self,
        url: &str,
        file: &str,
        market: &SignedMarket,
    ) -> Result<(Vec<u8>, Option<String>), String> {
        let now = self.unix_now();
        // A time kept from a file dated that far ahead (before the desk refused those, or while
        // the clock was wrong) is let go, so it cannot lock out the market's genuine files.
        let seen = Some(self.signed_seen(url)).filter(|seen| ahead(file, *seen, now).is_none());
        let seen = seen.unwrap_or(0);
        let fetched = self.get(url).and_then(|bytes| {
            let signature = self.get(&format!("{url}.minisig"))?;
            Ok((bytes, String::from_utf8_lossy(&signature).into_owned()))
        });
        // Refused as dated ahead, or not reached: either way the copy read before serves.
        let (refused, unreached) = match fetched {
            Ok((bytes, signature)) => {
                let time = check(&bytes, &signature, &market.keys, file, seen)?;
                match ahead(file, time, now) {
                    None => {
                        self.keep_signed(url, time, &bytes, &signature);
                        return Ok((bytes, None));
                    }
                    Some(why) => (Some(why), None),
                }
            }
            Err(why) => (None, Some(why)),
        };
        let Some((bytes, signature)) = self.kept_copy(url) else {
            return Err(refused.or(unreached).unwrap_or_default());
        };
        let time = check(&bytes, &signature, &market.keys, file, seen)?;
        if let Some(why) = ahead(file, time, now) {
            return Err(why);
        }
        let note = refused.map(|why| format!("{why}; the copy read before serves meanwhile"));
        Ok((bytes, note))
    }

    /// Seconds since the Unix epoch by this desk's clock.
    pub(crate) fn unix_now(&self) -> u64 {
        let now = self.clock.now().duration_since(UNIX_EPOCH);
        now.map_or(0, |since| since.as_secs())
    }

    /// The installed market apps that are off because their market withdrew the version installed,
    /// with the version kept to go back to (ADR 0915).
    pub(crate) fn withdrawn_apps(&self) -> Vec<MarketWithdrawn> {
        let records = self.market_records().into_iter();
        let off = records.filter(|(id, _)| self.app(id).is_some());
        off.filter_map(|(id, record)| {
            let reason = record.withdrawn?;
            let previous = self.previous_version(&id);
            Some(MarketWithdrawn {
                app: id,
                version: record.version,
                market: record.market,
                reason,
                previous,
            })
        })
        .collect()
    }

    /// Turn off every app this desk installed from `market` whose bundle the market withdrew, and say
    /// so. Once off it stays off: the app's record keeps why, and app.set_enabled refuses to turn it on.
    fn apply_withdrawn(&self, market: &str, withdrawn: &Withdrawn) -> Vec<String> {
        let mut notes = Vec::new();
        for (id, mut record) in self.market_records() {
            if record.market != market || record.withdrawn.is_some() {
                continue;
            }
            let Some(version) = withdrawn.find(&record.sha256) else {
                continue;
            };
            let reason = if version.reason.is_empty() {
                "no reason given".to_owned()
            } else {
                version.reason.clone()
            };
            record.withdrawn = Some(reason.clone());
            if self.rewrite_record(&id, &record).is_err() {
                continue;
            }
            self.turn_off_withdrawn(&id);
            notes.push(format!(
                "{} {} was withdrawn by its market ({reason}): it is turned off",
                version.id, version.version
            ));
        }
        notes
    }

    fn turn_off_withdrawn(&self, id: &str) {
        let info = self.registry().set_enabled(id, false);
        let Some(info) = info else {
            return;
        };
        self.unloaded(id);
        self.app_changed(id, AppChange::Disabled, info.revision);
        self.app_views_changed(&info);
        self.connector_toggled(id);
    }

    /// Why a market app may not be turned on: its market withdrew the version installed.
    pub(crate) fn withdrawn_reason(&self, id: &str) -> Option<String> {
        self.market_record(id).and_then(|r| r.withdrawn)
    }

    /// Whether the market app in `folder` is as it landed: no record, or a record from before the
    /// desk kept a hash, passes as before.
    pub(crate) fn landed_as_recorded(&self, id: &str, folder: &Path) -> Result<(), String> {
        let Some(expected) = self.market_record(id).and_then(|r| r.folder) else {
            return Ok(());
        };
        if folder_hash(folder, None) == expected {
            Ok(())
        } else {
            Err("its folder changed since its market installed it".to_owned())
        }
    }

    fn market_records(&self) -> Vec<(String, Record)> {
        let Some(dir) = self.market.dir.as_ref() else {
            return Vec::new();
        };
        let mut records = Vec::new();
        for entry in fs::read_dir(dir.join(RECORDS))
            .into_iter()
            .flatten()
            .flatten()
        {
            let path = entry.path();
            let Some(id) = path
                .file_name()
                .and_then(|n| n.to_str())
                .and_then(|n| n.strip_suffix(".json"))
            else {
                continue;
            };
            let record = fs::read(&path)
                .ok()
                .and_then(|text| serde_json::from_slice::<Record>(&text).ok());
            if let Some(record) = record {
                records.push((id.to_owned(), record));
            }
        }
        records
    }

    fn rewrite_record(&self, id: &str, record: &Record) -> std::io::Result<()> {
        let dir = self
            .market
            .dir
            .as_ref()
            .ok_or(std::io::ErrorKind::NotFound)?;
        let text = serde_json::to_vec_pretty(record)?;
        fs::write(dir.join(RECORDS).join(format!("{id}.json")), text)
    }

    pub(crate) fn signed_dir(&self) -> Option<PathBuf> {
        Some(self.market.dir.as_ref()?.join(RECORDS).join(SIGNED))
    }

    /// The latest time this desk accepted for the file at `url` (0 when none).
    fn signed_seen(&self, url: &str) -> u64 {
        self.seen_times().get(url).copied().unwrap_or(0)
    }

    fn seen_times(&self) -> BTreeMap<String, u64> {
        let file = self.signed_dir().map(|dir| dir.join("seen.json"));
        let text = file.and_then(|file| fs::read(file).ok());
        text.and_then(|text| serde_json::from_slice(&text).ok())
            .unwrap_or_default()
    }

    /// Remember `time` for `url` and keep the file and its signature for when the market is away.
    fn keep_signed(&self, url: &str, time: u64, bytes: &[u8], signature: &str) {
        let Some(dir) = self.signed_dir() else {
            return;
        };
        let _ = fs::create_dir_all(&dir);
        let mut seen = self.seen_times();
        seen.insert(url.to_owned(), time);
        if let Ok(text) = serde_json::to_vec_pretty(&seen) {
            let _ = fs::write(dir.join("seen.json"), text);
        }
        let name = sha256_hex(url.as_bytes());
        let _ = fs::write(dir.join(format!("{name}.bytes")), bytes);
        let _ = fs::write(dir.join(format!("{name}.minisig")), signature);
    }

    fn kept_copy(&self, url: &str) -> Option<(Vec<u8>, String)> {
        let dir = self.signed_dir()?;
        let name = sha256_hex(url.as_bytes());
        let bytes = fs::read(dir.join(format!("{name}.bytes"))).ok()?;
        let signature = fs::read_to_string(dir.join(format!("{name}.minisig"))).ok()?;
        Some((bytes, signature))
    }
}
