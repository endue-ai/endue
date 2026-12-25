//! A system in memory, for tests here and in the crates above. It keeps the sound and the
//! appearance it is set to, answers the power it was given, and records every change and act as a
//! [`Call`]; it checks a screenshot's target as the OS system does. It has Wi-Fi on a network named
//! `Home`, Bluetooth on with one connected and one paired device, brightness 70 and do-not-disturb
//! off, and no disk it can read until `with_disk`; two outputs (the speakers, then AirPods) and
//! two input sources (ABC, then 2-Set Korean), the first of each picked, and nothing playing until
//! play-pause (ADR 0660); two microphones (the Mac's own, then AirPods) at input volume 75 (ADR 0931); no machine or load it can tell until `with_machine` and `with_load`
//! (ADR 0795). `lacking` makes one of its calls `unsupported`, as the OS's are where it has no way.

use std::sync::{Mutex, MutexGuard};

use super::{
    Act, Appearance, Bluetooth, BluetoothDevice, Choice, Choices, Disk, Load, MAX_VOLUME, Machine,
    Media, Pane, Power, Sound, System, Wifi, machine, no_way, not_listed,
};
use crate::Error;

/// A change or an act the fake was asked for, in order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Call {
    Volume(u8),
    Muted(bool),
    Appearance(Appearance),
    Act(Act),
    Wifi(bool),
    Bluetooth(bool),
    Brightness(u8),
    Focus(bool),
    /// keep_awake: the minutes of a hold, or `None` for its release.
    Awake(Option<u32>),
    Pane(Pane),
    Output(String),
    InputSource(String),
    Microphone(String),
    InputVolume(u8),
    Media(Media),
}

#[derive(Debug)]
struct Inner {
    sound: Sound,
    appearance: Appearance,
    power: Power,
    wifi: Option<Wifi>,
    bluetooth: Bluetooth,
    brightness: u8,
    focus: bool,
    disk: Option<Disk>,
    machine: Option<Machine>,
    load: Option<Load>,
    outputs: Choices,
    input_sources: Choices,
    microphones: Choices,
    input_volume: u8,
    playing: bool,
    lacking: Vec<&'static str>,
    calls: Vec<Call>,
}

/// Starts at volume 50, not muted, light, on mains power with no battery.
#[derive(Debug)]
pub struct FakeSystem {
    inner: Mutex<Inner>,
}

impl Default for FakeSystem {
    fn default() -> Self {
        Self {
            inner: Mutex::new(Inner {
                sound: Sound {
                    volume: 50,
                    muted: false,
                },
                appearance: Appearance::Light,
                power: Power::default(),
                wifi: Some(Wifi {
                    on: true,
                    network: Some("Home".to_owned()),
                }),
                bluetooth: Bluetooth {
                    on: true,
                    devices: vec![
                        BluetoothDevice {
                            name: "AirPods".to_owned(),
                            connected: true,
                        },
                        BluetoothDevice {
                            name: "Keyboard".to_owned(),
                            connected: false,
                        },
                    ],
                },
                brightness: 70,
                focus: false,
                disk: None,
                machine: None,
                load: None,
                outputs: choices(&[
                    ("BuiltInSpeakerDevice", "MacBook Pro Speakers"),
                    ("AirPods-UID", "AirPods"),
                ]),
                input_sources: choices(&[
                    ("com.apple.keylayout.ABC", "ABC"),
                    ("com.apple.inputmethod.Korean.2SetKorean", "2-Set Korean"),
                ]),
                microphones: choices(&[
                    ("BuiltInMicrophoneDevice", "MacBook Pro Microphone"),
                    ("AirPods-UID:input", "AirPods"),
                ]),
                input_volume: 75,
                playing: false,
                lacking: Vec::new(),
                calls: Vec::new(),
            }),
        }
    }
}

/// `(id, name)` pairs, the first one picked.
fn choices(pairs: &[(&str, &str)]) -> Choices {
    Choices {
        current: pairs.first().map(|(id, _)| (*id).to_owned()),
        list: pairs
            .iter()
            .map(|(id, name)| Choice {
                id: (*id).to_owned(),
                name: (*name).to_owned(),
            })
            .collect(),
    }
}

impl FakeSystem {
    pub fn new() -> Self {
        Self::default()
    }

    /// Whether something plays now: play-pause turns it over.
    pub fn playing(&self) -> bool {
        self.inner().playing
    }

    /// Answer `power` from now on.
    pub fn with_power(self, power: Power) -> Self {
        self.inner().power = power;
        self
    }

    /// Answer `disk` from now on.
    pub fn with_disk(self, disk: Disk) -> Self {
        self.inner().disk = Some(disk);
        self
    }

    /// Answer `machine` and `load` from now on (ADR 0795).
    pub fn with_machine(self, machine: Machine, load: Load) -> Self {
        let mut inner = self.inner();
        (inner.machine, inner.load) = (Some(machine), Some(load));
        drop(inner);
        self
    }

    /// Answer `unsupported` to the call named `call` (`set_bluetooth`, `focus`, ...) from now on.
    pub fn lacking(self, call: &'static str) -> Self {
        self.inner().lacking.push(call);
        self
    }

    /// A computer without Wi-Fi.
    pub fn without_wifi(self) -> Self {
        self.inner().wifi = None;
        self
    }

    /// Every change and act so far, in order.
    pub fn calls(&self) -> Vec<Call> {
        self.inner().calls.clone()
    }

    /// The acts so far, in order.
    pub fn acts(&self) -> Vec<Act> {
        let calls = self.calls();
        calls
            .into_iter()
            .filter_map(|call| match call {
                Call::Act(act) => Some(act),
                _ => None,
            })
            .collect()
    }

    fn inner(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The fake, unless `call` is one it lacks.
    fn has(&self, call: &str) -> Result<MutexGuard<'_, Inner>, crate::Error> {
        let inner = self.inner();
        if inner.lacking.contains(&call) {
            return no_way(call);
        }
        Ok(inner)
    }
}

impl System for FakeSystem {
    fn sound(&self) -> Result<Sound, Error> {
        Ok(self.inner().sound)
    }

    fn set_volume(&self, volume: u8) -> Result<(), Error> {
        let volume = volume.min(MAX_VOLUME);
        let mut inner = self.inner();
        inner.sound.volume = volume;
        inner.calls.push(Call::Volume(volume));
        Ok(())
    }

    fn set_muted(&self, muted: bool) -> Result<(), Error> {
        let mut inner = self.inner();
        inner.sound.muted = muted;
        inner.calls.push(Call::Muted(muted));
        Ok(())
    }

    fn appearance(&self) -> Result<Appearance, Error> {
        Ok(self.inner().appearance)
    }

    fn set_appearance(&self, appearance: Appearance) -> Result<(), Error> {
        let mut inner = self.inner();
        inner.appearance = appearance;
        inner.calls.push(Call::Appearance(appearance));
        Ok(())
    }

    fn power(&self) -> Result<Power, Error> {
        Ok(self.inner().power)
    }

    fn act(&self, act: &Act) -> Result<(), Error> {
        act.check()?;
        self.inner().calls.push(Call::Act(act.clone()));
        Ok(())
    }

    fn wifi(&self) -> Result<Option<Wifi>, Error> {
        Ok(self.has("wifi")?.wifi.clone())
    }

    fn set_wifi(&self, on: bool) -> Result<(), Error> {
        let mut inner = self.has("set_wifi")?;
        let Some(wifi) = inner.wifi.as_mut() else {
            return no_way("Wi-Fi");
        };
        wifi.on = on;
        wifi.network = on.then(|| "Home".to_owned());
        inner.calls.push(Call::Wifi(on));
        Ok(())
    }

    fn bluetooth(&self) -> Result<Bluetooth, Error> {
        Ok(self.has("bluetooth")?.bluetooth.clone())
    }

    fn set_bluetooth(&self, on: bool) -> Result<(), Error> {
        let mut inner = self.has("set_bluetooth")?;
        inner.bluetooth.on = on;
        inner.calls.push(Call::Bluetooth(on));
        Ok(())
    }

    fn brightness(&self) -> Result<u8, Error> {
        Ok(self.has("brightness")?.brightness)
    }

    fn set_brightness(&self, level: u8) -> Result<(), Error> {
        let mut inner = self.has("set_brightness")?;
        inner.brightness = level.min(100);
        inner.calls.push(Call::Brightness(level.min(100)));
        Ok(())
    }

    fn focus(&self) -> Result<bool, Error> {
        Ok(self.has("focus")?.focus)
    }

    fn set_focus(&self, on: bool) -> Result<(), Error> {
        let mut inner = self.has("set_focus")?;
        inner.focus = on;
        inner.calls.push(Call::Focus(on));
        Ok(())
    }

    fn keep_awake(&self, minutes: Option<u32>) -> Result<(), Error> {
        self.has("keep_awake")?.calls.push(Call::Awake(minutes));
        Ok(())
    }

    fn open_pane(&self, pane: Pane) -> Result<(), Error> {
        self.has("open_pane")?.calls.push(Call::Pane(pane));
        Ok(())
    }

    fn outputs(&self) -> Result<Choices, Error> {
        Ok(self.has("outputs")?.outputs.clone())
    }

    fn set_output(&self, id: &str) -> Result<(), Error> {
        let mut inner = self.has("set_output")?;
        if !inner.outputs.has(id) {
            return not_listed("sound outputs", id);
        }
        inner.outputs.current = Some(id.to_owned());
        inner.calls.push(Call::Output(id.to_owned()));
        Ok(())
    }

    fn input_sources(&self) -> Result<Choices, Error> {
        Ok(self.has("input_sources")?.input_sources.clone())
    }

    fn set_input_source(&self, id: &str) -> Result<(), Error> {
        let mut inner = self.has("set_input_source")?;
        if !inner.input_sources.has(id) {
            return not_listed("input sources", id);
        }
        inner.input_sources.current = Some(id.to_owned());
        inner.calls.push(Call::InputSource(id.to_owned()));
        Ok(())
    }

    fn microphones(&self) -> Result<Choices, Error> {
        Ok(self.has("microphones")?.microphones.clone())
    }

    fn set_microphone(&self, id: &str) -> Result<(), Error> {
        let mut inner = self.has("set_microphone")?;
        if !inner.microphones.has(id) {
            return not_listed("microphones", id);
        }
        inner.microphones.current = Some(id.to_owned());
        inner.calls.push(Call::Microphone(id.to_owned()));
        Ok(())
    }

    fn input_volume(&self) -> Result<u8, Error> {
        Ok(self.has("input_volume")?.input_volume)
    }

    fn set_input_volume(&self, level: u8) -> Result<(), Error> {
        let mut inner = self.has("set_input_volume")?;
        inner.input_volume = level.min(MAX_VOLUME);
        inner.calls.push(Call::InputVolume(level.min(MAX_VOLUME)));
        Ok(())
    }

    fn media(&self, key: Media) -> Result<(), Error> {
        let mut inner = self.has("media")?;
        if key == Media::PlayPause {
            inner.playing = !inner.playing;
        }
        inner.calls.push(Call::Media(key));
        Ok(())
    }

    fn disk(&self) -> Result<Disk, Error> {
        match self.has("disk")?.disk {
            Some(disk) => Ok(disk),
            None => no_way("reading the disk"),
        }
    }

    fn machine(&self) -> Result<Machine, Error> {
        match self.has("machine")?.machine.clone() {
            Some(found) => Ok(found),
            None => machine::untold("what this computer is"),
        }
    }

    fn load(&self) -> Result<Load, Error> {
        match self.has("load")?.load {
            Some(load) => Ok(load),
            None => machine::untold("how this computer is doing"),
        }
    }
}
