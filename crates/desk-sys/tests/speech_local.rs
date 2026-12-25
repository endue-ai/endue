//! Acceptance tests of #1126 for the recogniser on Windows and Linux (ADR 0492): nothing is heard
//! before the person said yes and the model came whole; a recognition hands its audio to the
//! helper on stdin and reports the words it prints; a cancelled one leaves no helper running. A
//! shell script stands in for whisper.cpp. The last test measures word errors from recorded audio
//! with the real helper and model, by hand on a Windows or Linux runner. Each of the desk's six
//! languages has its OS recogniser's locale and reaches the helper as its own code (#1180).

use std::fs;
use std::path::{Path, PathBuf};

use desk_sys::ErrorCode;
use desk_sys::audio::Authorization;
use desk_sys::speech::local::{LANGS, Local, approved};
use desk_sys::speech::{Recogniser, locale, wer};

/// A folder of the test's own, removed after it.
struct Temp(PathBuf);

impl Temp {
    fn new() -> Self {
        use std::sync::atomic::{AtomicUsize, Ordering};
        static N: AtomicUsize = AtomicUsize::new(0);
        let n = N.fetch_add(1, Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("desk-sys-hearing-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

const VERSION: &str = "f281eb45af861ab5e5297d23694b7d46e090c02c";
const MODEL: &str = "ggml-small-q5_1.bin";

/// A model folder as desk-voice leaves it: `choice.json`, and the version's verified files.
fn model_folder(root: &Path, yes: bool, whole: bool) -> PathBuf {
    let dir = root.join(VERSION);
    fs::create_dir_all(&dir).unwrap();
    let choice = serde_json::json!({ "version": VERSION, "local": yes, "neverAsk": false });
    fs::write(root.join("choice.json"), choice.to_string()).unwrap();
    fs::write(dir.join(MODEL), b"weights!").unwrap();
    if whole {
        let manifest = serde_json::json!({
            "revision": VERSION,
            "files": [{ "name": MODEL, "size": 8, "hash": "0".repeat(64) }],
        });
        fs::write(dir.join("verified.json"), manifest.to_string()).unwrap();
    }
    dir.join(MODEL)
}

fn helper(dir: &Path, script: &str) -> PathBuf {
    let path = dir.join("eris-hearing");
    fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    }
    path
}

#[test]
fn nothing_is_heard_before_the_person_says_yes() {
    let dir = Temp::new();
    let root = dir.path().join("data");
    let hearing = Local::new(helper(dir.path(), "exit 0"), &root);
    let refused = |hearing: &Local| {
        assert!(LANGS.iter().all(|lang| !hearing.supports(lang)));
        let start = hearing.start("ko", 16_000, Box::new(|_| {}));
        assert_eq!(start.err().map(|e| e.code), Some(ErrorCode::Unsupported));
    };
    // No question answered yet.
    refused(&hearing);
    // A no.
    model_folder(&root, false, true);
    refused(&hearing);
    // A yes whose download has not ended.
    fs::remove_dir_all(&root).unwrap();
    model_folder(&root, true, false);
    refused(&hearing);
    // A yes, and the model came whole.
    let model = model_folder(&root, true, true);
    assert_eq!(approved(&root), Some(model));
    assert!(hearing.supports("ko") && hearing.supports("en"));
    assert!(!hearing.supports("es"));
    // Nothing for the OS to grant: the audio stays here.
    assert_eq!(hearing.authorization(), Authorization::Authorized);
    // Without its helper, no language is supported either.
    assert!(!Local::new(dir.path().join("missing"), &root).supports("en"));
}

#[cfg(unix)]
#[test]
fn a_recognition_hands_the_helper_its_audio_and_reports_its_words() {
    use std::sync::{Arc, Mutex};
    let dir = Temp::new();
    let root = dir.path().join("data");
    let model = model_folder(&root, true, true);
    let seen = dir.path().join("seen");
    // The stand-in says what it was given, keeps the audio's header, and prints a segment.
    let script = format!(
        "echo \"$@\" > {seen}/args\nhead -c 4 > {seen}/head\ncat > /dev/null\nprintf ' 안녕하세요.\\n [BLANK_AUDIO]\\n 반갑습니다.\\n'",
        seen = seen.display()
    );
    fs::create_dir_all(&seen).unwrap();
    let hearing = Local::new(helper(dir.path(), &script), &root);
    let heard = Arc::new(Mutex::new(Vec::new()));
    let said = Arc::clone(&heard);
    let mut recognition = hearing
        .start(
            "ko",
            16_000,
            Box::new(move |words| said.lock().unwrap().push(words)),
        )
        .unwrap();
    // Three seconds of 20 ms frames: the words so far are asked for once.
    for _ in 0..150 {
        recognition.feed(&[0i16; 320]);
    }
    let finished = recognition.finish();
    assert_eq!(finished, "안녕하세요. 반갑습니다.");
    let args = fs::read_to_string(seen.join("args")).unwrap();
    assert_eq!(
        args.trim(),
        format!(
            "-m {} -l ko --no-timestamps --no-prints -f -",
            model.display()
        )
    );
    assert_eq!(fs::read(seen.join("head")).unwrap(), b"RIFF");
    let so_far = heard.lock().unwrap().clone();
    assert!(
        so_far
            .iter()
            .all(|words| words == "안녕하세요. 반갑습니다."),
        "{so_far:?}"
    );
    // Nothing of the audio was left on disk beside what the stand-in wrote itself.
    let mut left: Vec<_> = fs::read_dir(&seen)
        .unwrap()
        .flatten()
        .map(|e| e.file_name())
        .collect();
    left.sort();
    assert_eq!(left, ["args", "head"]);
}

/// #1180: every desk language has the OS recogniser's locale and is whisper's own code, so the
/// desk is heard in Japanese, Chinese, French and German as in Korean and English.
#[test]
fn each_desk_language_has_its_recogniser_locale() {
    let locales: Vec<_> = ["ko", "en", "ja", "zh", "fr", "de"]
        .into_iter()
        .map(locale)
        .collect();
    let want = ["ko-KR", "en-US", "ja-JP", "zh-CN", "fr-FR", "de-DE"].map(Some);
    assert_eq!(locales, want);
    assert_eq!(locale("es"), None);
    assert_eq!(locale("ja-JP"), None);

    #[cfg(unix)]
    for lang in ["ja", "zh", "fr", "de"] {
        let dir = Temp::new();
        let root = dir.path().join("data");
        model_folder(&root, true, true);
        let args = dir.path().join("args");
        let script = format!(
            "echo \"$@\" > {}\ncat > /dev/null\necho ' ok'",
            args.display()
        );
        let hearing = Local::new(helper(dir.path(), &script), &root);
        assert!(hearing.supports(lang), "{lang}");
        let mut recognition = hearing.start(lang, 16_000, Box::new(|_| {})).unwrap();
        recognition.feed(&[0i16; 320]);
        assert_eq!(recognition.finish(), "ok", "{lang}");
        let args = fs::read_to_string(&args).unwrap();
        assert!(args.contains(&format!(" -l {lang} ")), "{lang}: {args}");
    }
}

#[cfg(unix)]
#[test]
fn dropping_a_recognition_ends_its_helper() {
    use std::time::{Duration, Instant};
    let dir = Temp::new();
    let root = dir.path().join("data");
    model_folder(&root, true, true);
    let pid = dir.path().join("pid");
    let script = format!("echo $$ > {}\nexec sleep 60", pid.display());
    let hearing = Local::new(helper(dir.path(), &script), &root);
    let mut recognition = hearing.start("en", 16_000, Box::new(|_| {})).unwrap();
    for _ in 0..110 {
        recognition.feed(&[0i16; 320]);
    }
    let start = Instant::now();
    while !pid.exists() {
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "the helper never started"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
    drop(recognition);
    let pid = fs::read_to_string(&pid).unwrap();
    let alive = std::process::Command::new("/bin/sh")
        .args(["-c", &format!("kill -0 {} 2>/dev/null", pid.trim())])
        .status()
        .unwrap();
    assert!(!alive.success(), "the helper still runs");
}

#[test]
fn word_errors_count_substitutions_insertions_and_deletions() {
    assert_eq!(wer::errors("Turn it down.", "turn it down", "en"), (0, 3));
    assert_eq!(wer::errors("turn it down", "turn down", "en"), (1, 3));
    assert_eq!(wer::errors("turn it down", "turn it up now", "en"), (2, 3));
    assert_eq!(
        wer::errors("소리 좀 줄여 줘", "소리 좀 줄여줘", "ko"),
        (2, 4)
    );
    assert_eq!(wer::errors("音を下げて", "音を下げた", "ja"), (1, 5));
    assert!((wer::rate(&[(1, 3), (2, 7)]) - 0.3).abs() < 1e-9);
    assert_eq!(wer::rate(&[]), 0.0);
}

/// By hand on a Windows or Linux runner, with whisper.cpp's `whisper-cli` and the model:
/// `DESK_TEST_HEARING_HELPER=… DESK_TEST_HEARING_MODEL=… DESK_TEST_HEARING_AUDIO=… cargo test -p
/// desk-sys --features speech --test speech_local -- --ignored --nocapture`. The audio folder has
/// `ko/` and `en/`, each with `<name>.wav` (16-bit mono) and `<name>.txt` (what was said). It
/// prints the word error rate per language, and fails above the budget ADR 0492 names.
#[test]
#[ignore = "needs whisper.cpp's helper, the model and recorded audio (docs/qa/voice-windows-linux.md)"]
fn recorded_audio_is_heard_within_its_word_error_budget() {
    let var =
        |name: &str| PathBuf::from(std::env::var_os(name).unwrap_or_else(|| panic!("{name}")));
    let helper = var("DESK_TEST_HEARING_HELPER");
    let model = var("DESK_TEST_HEARING_MODEL");
    let audio = var("DESK_TEST_HEARING_AUDIO");
    for (lang, budget) in [("en", 0.10), ("ko", 0.25)] {
        let mut lines = Vec::new();
        for entry in fs::read_dir(audio.join(lang)).unwrap().flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("wav") {
                continue;
            }
            let said = fs::read_to_string(path.with_extension("txt")).unwrap();
            let out = std::process::Command::new(&helper)
                .arg("-m")
                .arg(&model)
                .args(["-l", lang, "--no-timestamps", "--no-prints", "-f"])
                .arg(&path)
                .output()
                .unwrap();
            let heard = desk_sys::speech::words(&String::from_utf8_lossy(&out.stdout), lang);
            let line = wer::errors(&said, &heard, lang);
            println!("{lang} {}: {line:?} heard {heard:?}", path.display());
            lines.push(line);
        }
        let rate = wer::rate(&lines);
        println!(
            "{lang}: WER {:.1}% over {} lines",
            rate * 100.0,
            lines.len()
        );
        assert!(!lines.is_empty(), "no recordings in {lang}");
        assert!(rate <= budget, "{lang} WER {rate:.3} is above {budget}");
    }
}
