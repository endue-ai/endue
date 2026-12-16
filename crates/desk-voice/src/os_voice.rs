//! The system's own programs the voice runs, by their full paths and with fixed arguments (ADR
//! 0492): its voice, where the local one is not (`say` on macOS, System.Speech through Windows
//! PowerShell, `espeak-ng` else `spd-say` on Linux), a packaged recording's player, and curl. The
//! text to say goes on the program's stdin, never into an argument or a script; on Windows the
//! language and a recording's path reach the fixed script as its environment.
use std::{
    io,
    path::{Path, PathBuf},
    process::Command,
};

/// Where Linux's programs are looked for, in order. Never `PATH`.
const DIRS: [&str; 2] = ["/usr/bin", "/bin"];

/// Says stdin in `$env:ERIS_VOICE_LANG` with an installed voice of that language, if there is one.
const SPEAK: &str = "$ErrorActionPreference='Stop';\
[Console]::InputEncoding=[Text.Encoding]::UTF8;\
Add-Type -AssemblyName System.Speech;\
$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;\
$v=$s.GetInstalledVoices()|Where-Object{$_.Enabled -and \
$_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $env:ERIS_VOICE_LANG}|Select-Object -First 1;\
if($v){$s.SelectVoice($v.VoiceInfo.Name)};\
$s.Speak([Console]::In.ReadToEnd())";
/// Plays the WAV at `$env:ERIS_VOICE_WAV` to its end.
const PLAY: &str = "(New-Object Media.SoundPlayer $env:ERIS_VOICE_WAV).PlaySync()";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Os {
    Mac,
    Windows,
    Linux,
}

impl Os {
    fn this() -> Self {
        if cfg!(target_os = "macos") {
            Os::Mac
        } else if cfg!(windows) {
            Os::Windows
        } else {
            Os::Linux
        }
    }
}

fn system_root() -> PathBuf {
    desk_env::SystemRoot
        .get()
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"))
}

/// `name` among the system's own programs: System32 on Windows, `/usr/bin` elsewhere.
pub(crate) fn program(name: &str) -> PathBuf {
    if cfg!(windows) {
        system_root().join("System32").join(format!("{name}.exe"))
    } else {
        Path::new("/usr/bin").join(name)
    }
}

fn found(name: &str, dirs: &[&str]) -> Option<PathBuf> {
    dirs.iter()
        .map(|dir| Path::new(dir).join(name))
        .find(|path| path.is_file())
}

fn powershell(script: &str) -> Command {
    let exe = system_root().join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let mut cmd = Command::new(exe);
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", script]);
    hidden(&mut cmd);
    cmd
}

/// No console window flashes up on Windows.
fn hidden(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    #[cfg(not(windows))]
    let _ = cmd;
}

fn missing(what: &str) -> io::Error {
    io::Error::new(io::ErrorKind::NotFound, what.to_owned())
}

/// espeak-ng's voice for a language of the desk's.
fn espeak_voice(lang: &str) -> &str {
    match lang {
        "zh" => "cmn",
        other => other,
    }
}

/// The system's voice for `lang`, reading what to say from its stdin; on a Mac a woman's first where
/// `woman` (ADR 0772).
pub(crate) fn speaker(lang: &str, woman: bool) -> io::Result<Command> {
    speaker_on(Os::this(), lang, woman, &DIRS)
}

pub(crate) fn speaker_on(os: Os, lang: &str, woman: bool, dirs: &[&str]) -> io::Result<Command> {
    match os {
        Os::Mac => {
            let mut cmd = Command::new("/usr/bin/say");
            // With no recognised voice installed, leave the Mac's chosen default in effect.
            if let Some(voice) = crate::system_voice::for_language(lang, woman) {
                cmd.args(["-v", voice]);
            }
            Ok(cmd)
        }
        Os::Windows => {
            let mut cmd = powershell(SPEAK);
            cmd.env("ERIS_VOICE_LANG", lang);
            Ok(cmd)
        }
        Os::Linux => {
            if let Some(espeak) = found("espeak-ng", dirs) {
                let mut cmd = Command::new(espeak);
                cmd.args(["--stdin", "-v", espeak_voice(lang)]);
                return Ok(cmd);
            }
            let spd = found("spd-say", dirs).ok_or_else(|| {
                missing("no system voice: install espeak-ng or speech-dispatcher")
            })?;
            let mut cmd = Command::new(spd);
            cmd.args(["--wait", "--pipe-mode", "--language", lang]);
            Ok(cmd)
        }
    }
}

/// The rate the system's voice renders a piped line at (ADR 0759).
pub(crate) const RENDER_RATE: u32 = 24_000;

/// The system's voice for `lang` saying its stdin into a 16-bit mono WAV at `path` instead of the
/// device, for the desk to play (ADR 0759). Only the Mac's `say` does; elsewhere none.
pub(crate) fn renderer(lang: &str, woman: bool, path: &Path) -> io::Result<Command> {
    renderer_on(Os::this(), lang, woman, path)
}

pub(crate) fn renderer_on(os: Os, lang: &str, woman: bool, path: &Path) -> io::Result<Command> {
    if os != Os::Mac {
        return Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "only the Mac's system voice renders a line to a file",
        ));
    }
    let mut cmd = speaker_on(os, lang, woman, &DIRS)?;
    cmd.args([
        "--file-format=WAVE",
        &format!("--data-format=LEI16@{RENDER_RATE}"),
        "-o",
    ]);
    cmd.arg(path);
    Ok(cmd)
}

/// A player for the packaged WAV at `path`, to its end.
pub(crate) fn player(path: &Path) -> io::Result<Command> {
    player_on(Os::this(), path, &DIRS)
}

pub(crate) fn player_on(os: Os, path: &Path, dirs: &[&str]) -> io::Result<Command> {
    match os {
        Os::Mac => {
            let mut cmd = Command::new("/usr/bin/afplay");
            cmd.arg(path);
            Ok(cmd)
        }
        Os::Windows => {
            let mut cmd = powershell(PLAY);
            cmd.env("ERIS_VOICE_WAV", path);
            Ok(cmd)
        }
        Os::Linux => {
            let program = ["pw-play", "paplay", "aplay"]
                .iter()
                .find_map(|name| found(name, dirs))
                .ok_or_else(|| {
                    missing("no audio player: install PipeWire, PulseAudio or ALSA's utilities")
                })?;
            let mut cmd = Command::new(program);
            cmd.arg(path);
            Ok(cmd)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(cmd: &Command) -> Vec<String> {
        cmd.get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect()
    }

    fn env(cmd: &Command, name: &str) -> Option<String> {
        cmd.get_envs()
            .find(|(key, _)| *key == name)
            .and_then(|(_, value)| value.map(|v| v.to_string_lossy().into_owned()))
    }

    #[test]
    fn only_the_mac_renders_a_line_to_a_file_with_fixed_arguments() {
        let path = Path::new("/tmp/eris say.wav");
        let cmd = renderer_on(Os::Mac, "ko", false, path).unwrap();
        assert_eq!(cmd.get_program(), "/usr/bin/say");
        let all = args(&cmd);
        let tail = &all[all.len() - 4..];
        assert_eq!(
            tail,
            [
                "--file-format=WAVE",
                "--data-format=LEI16@24000",
                "-o",
                "/tmp/eris say.wav"
            ]
        );
        assert!(renderer_on(Os::Linux, "ko", false, path).is_err());
        assert!(renderer_on(Os::Windows, "ko", false, path).is_err());
    }

    #[test]
    fn windows_says_stdin_with_a_fixed_script_and_the_language_beside_it() {
        let cmd = speaker_on(Os::Windows, "ko", false, &DIRS).unwrap();
        assert!(
            cmd.get_program()
                .to_string_lossy()
                .ends_with("powershell.exe")
        );
        assert_eq!(
            args(&cmd)[..3],
            ["-NoProfile", "-NonInteractive", "-Command"]
        );
        assert_eq!(args(&cmd)[3], SPEAK);
        assert_eq!(env(&cmd, "ERIS_VOICE_LANG").as_deref(), Some("ko"));
        let play = player_on(Os::Windows, Path::new(r"C:\a b.wav"), &DIRS).unwrap();
        assert_eq!(args(&play)[3], PLAY);
        assert_eq!(env(&play, "ERIS_VOICE_WAV").as_deref(), Some(r"C:\a b.wav"));
    }

    #[test]
    fn linux_says_stdin_with_espeak_ng_else_speech_dispatcher() {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().to_str().unwrap().to_owned();
        let dirs = [bin.as_str()];
        let none = speaker_on(Os::Linux, "en", false, &dirs).unwrap_err();
        assert!(none.to_string().contains("espeak-ng"));
        std::fs::write(dir.path().join("spd-say"), "").unwrap();
        let spd = speaker_on(Os::Linux, "ko", false, &dirs).unwrap();
        assert_eq!(args(&spd), ["--wait", "--pipe-mode", "--language", "ko"]);
        std::fs::write(dir.path().join("espeak-ng"), "").unwrap();
        let espeak = speaker_on(Os::Linux, "zh", false, &dirs).unwrap();
        assert_eq!(espeak.get_program(), dir.path().join("espeak-ng"));
        assert_eq!(args(&espeak), ["--stdin", "-v", "cmn"]);
        assert!(player_on(Os::Linux, Path::new("/a.wav"), &dirs).is_err());
        std::fs::write(dir.path().join("paplay"), "").unwrap();
        let play = player_on(Os::Linux, Path::new("/a.wav"), &dirs).unwrap();
        assert_eq!(
            (play.get_program(), args(&play)),
            (
                dir.path().join("paplay").as_os_str(),
                vec!["/a.wav".to_owned()]
            )
        );
    }
}
