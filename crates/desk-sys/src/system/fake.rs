//! A system in memory, for tests here and in the crates above. It keeps the sound and the
//! appearance it is set to, answers the power it was given, and records every change and act as a
//! [`Call`]; it checks a screenshot's target as the OS system does.

use std::sync::{Mutex, MutexGuard};

use super::{Act, Appearance, MAX_VOLUME, Power, Sound, System, check_shot};
use crate::Error;

/// A change or an act the fake was asked for, in order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Call {
    Volume(u8),
    Muted(bool),
    Appearance(Appearance),
    Act(Act),
}

#[derive(Debug)]
struct Inner {
    sound: Sound,
    appearance: Appearance,
    power: Power,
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
                calls: Vec::new(),
            }),
        }
    }
}

impl FakeSystem {
    pub fn new() -> Self {
        Self::default()
    }

    /// Answer `power` from now on.
    pub fn with_power(self, power: Power) -> Self {
        self.inner().power = power;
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
        if let Act::Screenshot(shot) = act {
            check_shot(shot)?;
        }
        self.inner().calls.push(Call::Act(act.clone()));
        Ok(())
    }
}
