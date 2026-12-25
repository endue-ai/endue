//! The OS output over cpal's default host: the default output device at its own rate, channels and
//! sample format. Each callback asks the speaker for mono samples and copies them to every channel;
//! it does nothing else.

use std::any::Any;
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{ErrorKind, FromSample, SampleFormat, SizedSample};

use super::own::{self, Loopback};
use super::speaker::{OutputDevice, Pull};
use crate::{Error, ErrorCode};

/// How long cpal may take to open a stream, where the backend honours it.
const OPEN_TIMEOUT: Duration = Duration::from_secs(10);

/// The default output, as cpal finds it when the speaker opens it, or the one with a name.
#[derive(Default)]
pub(super) struct SystemOutput {
    pub(super) named: Option<String>,
}

impl SystemOutput {
    fn device(&self) -> Option<cpal::Device> {
        let host = cpal::default_host();
        let Some(named) = &self.named else {
            return host.default_output_device();
        };
        let mut devices = host.output_devices().ok()?;
        devices.find(|device| device.description().is_ok_and(|d| d.name() == named))
    }
}

/// The first virtual microphone the person installed (`own::is_virtual`) that both plays and records.
pub(super) fn loopback() -> Option<Loopback> {
    let host = cpal::default_host();
    let mut inputs = host.input_devices().ok()?;
    inputs.find_map(|device| {
        let name = device.description().ok()?.name().to_owned();
        let both = own::is_virtual(&name) && device.default_output_config().is_ok();
        // cpal writes an id as `<host>:<the system's own id>`.
        let id = both.then(|| device.id().ok()).flatten()?.to_string();
        let uid = id.split_once(':').map(|(_, uid)| uid.to_owned())?;
        Some(Loopback { name, uid })
    })
}

impl OutputDevice for SystemOutput {
    fn open(&self, pull: Pull) -> Result<(Box<dyn Any + Send>, u32), Error> {
        let device = self
            .device()
            .ok_or_else(|| Error::new(ErrorCode::NotFound, "there is no such output device"))?;
        let config = device.default_output_config().map_err(opening)?;
        let rate = config.sample_rate();
        let channels = usize::from(config.channels().max(1));
        macro_rules! build {
            ($sample:ty) => {
                stream::<$sample>(&device, &config, channels, pull)
            };
        }
        let stream = match config.sample_format() {
            SampleFormat::I8 => build!(i8),
            SampleFormat::I16 => build!(i16),
            SampleFormat::I32 => build!(i32),
            SampleFormat::U8 => build!(u8),
            SampleFormat::U16 => build!(u16),
            SampleFormat::U32 => build!(u32),
            SampleFormat::F32 => build!(f32),
            SampleFormat::F64 => build!(f64),
            other => Err(cpal::Error::with_message(
                ErrorKind::UnsupportedConfig,
                format!("{other} samples cannot be played"),
            )),
        }
        .map_err(opening)?;
        stream.play().map_err(opening)?;
        Ok((Box::new(stream), rate))
    }
}

/// An output stream of `T` that fills each frame's channels with the speaker's mono sample.
fn stream<T>(
    device: &cpal::Device,
    config: &cpal::SupportedStreamConfig,
    channels: usize,
    mut pull: Pull,
) -> Result<cpal::Stream, cpal::Error>
where
    T: SizedSample + FromSample<f32>,
{
    let mut mono: Vec<f32> = Vec::new();
    device.build_output_stream::<T, _, _>(
        config.config(),
        move |data: &mut [T], _: &cpal::OutputCallbackInfo| {
            let frames = data.len() / channels;
            mono.resize(frames, 0.0);
            pull(&mut mono);
            for (frame, &sample) in data.chunks_exact_mut(channels).zip(mono.iter()) {
                frame.fill(T::from_sample(sample.clamp(-1.0, 1.0)));
            }
        },
        // A glitch or a reroute: the stream goes on, and a gone device ends in silence.
        |_err: cpal::Error| {},
        Some(OPEN_TIMEOUT),
    )
}

fn opening(err: cpal::Error) -> Error {
    match err.kind() {
        ErrorKind::DeviceNotAvailable => {
            Error::new(ErrorCode::NotFound, "the output device is not there")
        }
        _ => Error::new(
            ErrorCode::IoError,
            format!("opening the output device: {err}"),
        ),
    }
}
