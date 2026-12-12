//! One run of the recogniser's helper (ADR 0492): whisper.cpp's `whisper-cli`, beside the desk as
//! `eris-hearing`. It gets the model, the language and the audio as a WAV on its stdin, and prints
//! the words. Nothing is written to disk, and the helper has no network of its own to reach.

use std::io::{self, Read, Write};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::thread;

/// A run that can be ended from another thread. Once closed, it starts no other.
#[derive(Default)]
pub(crate) struct Slot(Mutex<Held>);

#[derive(Default)]
struct Held {
    closed: bool,
    child: Option<Child>,
}

impl Slot {
    /// End the helper that runs now, and start no other.
    pub(crate) fn close(&self) {
        let mut held = lock(&self.0);
        held.closed = true;
        if let Some(mut child) = held.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn ended() -> io::Error {
    io::Error::other("the recognition ended")
}

/// The helper's command: fixed arguments, the model's path, a language of the desk's and, when the
/// person has words of their own, whisper's prompt with them (ADR 0696).
pub fn command(helper: &Path, model: &Path, lang: &str, prompt: Option<&str>) -> Command {
    let mut cmd = Command::new(helper);
    cmd.arg("-m")
        .arg(model)
        .args(["-l", lang, "--no-timestamps", "--no-prints"]);
    if let Some(prompt) = prompt {
        cmd.arg("--prompt").arg(prompt);
    }
    cmd.args(["-f", "-"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: no console flashes up while she listens.
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

/// Run `cmd` over `samples` at `rate`, in `slot`, and answer the words it printed.
pub(crate) fn run(
    mut cmd: Command,
    lang: &str,
    rate: u32,
    samples: &[i16],
    slot: &Slot,
) -> io::Result<String> {
    let (mut input, mut output) = {
        let mut held = lock(&slot.0);
        if held.closed {
            return Err(ended());
        }
        let mut child = cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let input = child.stdin.take();
        let output = child.stdout.take();
        held.child = Some(child);
        (input.ok_or_else(ended)?, output.ok_or_else(ended)?)
    };
    let audio = wav(rate, samples);
    // Written on a thread of its own, so a helper that prints before it read everything cannot
    // hold both ends.
    let writer = thread::Builder::new().spawn(move || {
        let _ = input.write_all(&audio);
    });
    let mut printed = Vec::new();
    let read = output.read_to_end(&mut printed);
    if let Ok(writer) = writer {
        let _ = writer.join();
    }
    // `close` may have taken it already.
    let mut child = lock(&slot.0).child.take().ok_or_else(ended)?;
    let status = child.wait()?;
    read?;
    if !status.success() {
        return Err(io::Error::other(format!(
            "the recogniser ended with {status}"
        )));
    }
    Ok(words(&String::from_utf8_lossy(&printed), lang))
}

/// Mono LINEAR16 `samples` at `rate` as a WAV file.
pub fn wav(rate: u32, samples: &[i16]) -> Vec<u8> {
    let data = u32::try_from(samples.len() * 2).unwrap_or(u32::MAX - 36);
    let mut out = Vec::with_capacity(44 + samples.len() * 2);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM
    out.extend_from_slice(&1u16.to_le_bytes()); // mono
    out.extend_from_slice(&rate.to_le_bytes());
    out.extend_from_slice(&(rate * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data.to_le_bytes());
    for sample in samples {
        out.extend_from_slice(&sample.to_le_bytes());
    }
    out
}

/// What the helper printed as one line of words: a segment a line, without the marks it prints
/// for no speech (`[BLANK_AUDIO]`, `(music)`). Japanese and Chinese are written without spaces.
pub fn words(printed: &str, lang: &str) -> String {
    let joint = if matches!(lang, "ja" | "zh") { "" } else { " " };
    let segments: Vec<&str> = printed
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !is_mark(line))
        .collect();
    super::cut(&segments.join(joint))
}

fn is_mark(line: &str) -> bool {
    let enclosed = |open, close| line.starts_with(open) && line.ends_with(close);
    enclosed('[', ']') || enclosed('(', ')') || enclosed('*', '*')
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_wav_says_its_rate_and_length() {
        let file = wav(16_000, &[1, -1, 3]);
        assert_eq!(file.len(), 50);
        assert_eq!(&file[..4], b"RIFF");
        assert_eq!(
            u32::from_le_bytes([file[24], file[25], file[26], file[27]]),
            16_000
        );
        assert_eq!(
            u32::from_le_bytes([file[40], file[41], file[42], file[43]]),
            6
        );
        assert_eq!(&file[44..46], &1i16.to_le_bytes());
    }

    #[test]
    fn printed_segments_become_one_line() {
        assert_eq!(
            words(" Hello there.\n how are you?\n", "en"),
            "Hello there. how are you?"
        );
        assert_eq!(words(" [BLANK_AUDIO]\n", "en"), "");
        assert_eq!(
            words(" 안녕하세요.\n (박수)\n 반갑습니다.\n", "ko"),
            "안녕하세요. 반갑습니다."
        );
        assert_eq!(
            words(" こんにちは。\n 元気です。\n", "ja"),
            "こんにちは。元気です。"
        );
    }

    #[test]
    fn the_command_is_fixed_but_for_the_model_and_the_language() {
        let cmd = command(
            Path::new("/opt/endue/eris-hearing"),
            Path::new("/m/ggml.bin"),
            "ko",
            None,
        );
        let args: Vec<_> = cmd
            .get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            args,
            [
                "-m",
                "/m/ggml.bin",
                "-l",
                "ko",
                "--no-timestamps",
                "--no-prints",
                "-f",
                "-"
            ]
        );
    }
}
