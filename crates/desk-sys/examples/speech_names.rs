//! How often the on-device recogniser gets the person's names wrong, without and with their words
//! (#1318, ADR 0696). Each line below is said by the system voice into 16 kHz audio, kept in memory,
//! and heard twice by this computer's recogniser: once as it is, once started with the person's
//! words (`Recogniser::start_with`). A name counts as heard when one of its spellings is in the
//! words, case and spaces aside. It prints the name error rate and the word error rate of each run,
//! and how sure the recogniser said it was of the words it got right and wrong (ADR 0876): for each
//! limit, how many wrong words and lines with an error fall below it, and how many right ones do.
//!
//! macOS: `cargo run -p desk-sys --features speech --example speech_names -- [ko|en]`. Speech asks
//! for its own grant and needs a usage description, so the example runs itself again as a small app
//! bundle in a temporary folder (`open -W`), whose report it prints; the OS asks once.

use std::path::{Path, PathBuf};
use std::process::Command;

use desk_sys::speech::{self, Final, Recogniser, wer};

/// A line, and its names: each name's spellings, `|` apart.
const KO: &[(&str, &[&str])] = &[
    ("시드한테 보고서 정리해 달라고 해", &["Seed|시드"]),
    ("틴에게 오늘 일정 물어봐", &["Tin|틴"]),
    ("뮤즈한테 발표 자료 디자인 맡겨", &["Muse|뮤즈"]),
    ("슬랙 열어", &["Slack|슬랙"]),
    ("노션으로 전환해", &["Notion|노션"]),
    ("피그마 닫아", &["Figma|피그마"]),
    ("김민수한테 메일 보내", &["김민수"]),
    ("이서연 씨에게 전화해 줘", &["이서연"]),
    ("엔듀 데스크 프로젝트 열어", &["엔듀|endue", "데스크|Desk"]),
    (
        "에리스 히어링 빌드 상태 알려 줘",
        &["에리스|Eris", "히어링|hearing"],
    ),
    ("시드랑 틴한테 같이 회의 잡아", &["Seed|시드", "Tin|틴"]),
    ("뮤즈가 만든 시안 보여 줘", &["Muse|뮤즈"]),
    ("오비스 앱 실행해", &["오비스|Orbis"]),
    ("카이로스 단축어 실행", &["카이로스|Kairos"]),
    ("박지훈에게 문자 보내", &["박지훈"]),
    ("영화 모드 켜", &["영화 모드"]),
    ("오로라 폴더 열어", &["오로라|Aurora"]),
    ("시드한테 이번 주 매출 정리 부탁해", &["Seed|시드"]),
    ("틴, 내일 아침 브리핑 준비해", &["Tin|틴"]),
    ("뮤즈한테 로고 다시 그려 달라고 해", &["Muse|뮤즈"]),
];

const EN: &[(&str, &[&str])] = &[
    ("Ask Seed to sum up the report", &["Seed"]),
    ("Tell Tin to check my calendar", &["Tin"]),
    ("Have Muse design the slides", &["Muse"]),
    ("Open Slack", &["Slack"]),
    ("Switch to Notion", &["Notion"]),
    ("Email Minsu Kim the draft", &["Minsu Kim"]),
    ("Call Seoyeon Lee", &["Seoyeon Lee"]),
    ("Open the endue desk project", &["endue", "desk"]),
    ("Run the Kairos shortcut", &["Kairos"]),
    ("Open Orbis", &["Orbis"]),
    ("Ask Seed and Tin to meet at three", &["Seed", "Tin"]),
    ("Show me what Muse made", &["Muse"]),
];

/// The person's words, as the desk would gather them: names first, then phrases and apps.
fn words(lang: &str) -> Vec<String> {
    let mine: &[&str] = match lang {
        "ko" => &[
            "Seed",
            "Tin",
            "Muse",
            "에리스",
            "김민수",
            "이서연",
            "박지훈",
            "Kairos",
            "영화 모드",
            "endue",
            "Desk",
            "eris-hearing",
            "Aurora",
            "Orbis",
            "Slack",
            "Notion",
            "Figma",
        ],
        _ => &[
            "Seed",
            "Tin",
            "Muse",
            "Minsu Kim",
            "Seoyeon Lee",
            "Kairos",
            "endue",
            "desk",
            "Orbis",
            "Slack",
            "Notion",
            "Figma",
        ],
    };
    mine.iter().map(|w| (*w).to_owned()).collect()
}

fn squeezed(text: &str) -> String {
    text.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// Whether one of the name's spellings is in `heard`.
fn has(heard: &str, name: &str) -> bool {
    let heard = squeezed(heard);
    name.split('|')
        .any(|spelling| heard.contains(&squeezed(spelling)))
}

/// One line said by the system voice, as 16 kHz LINEAR16.
fn said(line: &str, lang: &str, dir: &Path) -> Result<Vec<i16>, String> {
    let voice = if lang == "ko" { "Yuna" } else { "Samantha" };
    let file = dir.join("line.wav");
    let made = Command::new("say")
        .args(["-v", voice, "-o"])
        .arg(&file)
        .args(["--file-format=WAVE", "--data-format=LEI16@16000", line])
        .status()
        .map_err(|e| format!("say: {e}"))?;
    if !made.success() {
        return Err(format!("say ended with {made}"));
    }
    let bytes = std::fs::read(&file).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&file);
    let data = bytes
        .windows(4)
        .position(|w| w == b"data")
        .ok_or("no data in the WAV")?;
    Ok(bytes[data + 8..]
        .as_chunks::<2>()
        .0
        .iter()
        .map(|b| i16::from_le_bytes(*b))
        .collect())
}

/// What the recogniser heard of `samples`, fed as 20 ms frames, with `words` or none.
fn heard(speech: &dyn Recogniser, lang: &str, samples: &[i16], words: &[String]) -> Final {
    let Ok(mut run) = speech.start_with(lang, 16_000, words, Box::new(|_| {})) else {
        return Final::default();
    };
    for frame in samples.chunks(320) {
        run.feed(frame);
    }
    // Half a second of silence, as a person's pause, then the end.
    for _ in 0..25 {
        run.feed(&[0; 320]);
    }
    run.finish_sure()
}

/// How sure the recogniser was of what it heard: each word's confidence and whether it was said,
/// and each line's least confidence and whether it had an error (ADR 0876).
#[derive(Default)]
struct Sure {
    words: Vec<(f32, bool)>,
    lines: Vec<(f32, bool)>,
}

impl Sure {
    fn add(&mut self, line: &str, heard: &Final, lang: &str, wrong: bool) {
        let said = wer::units(line, lang);
        let mut least = f32::INFINITY;
        for (word, sure) in &heard.words {
            let units = wer::units(word, lang);
            if units.is_empty() {
                continue;
            }
            least = least.min(*sure);
            self.words
                .push((*sure, units.iter().all(|u| said.contains(u))));
        }
        if least.is_finite() {
            self.lines.push((least, !wrong));
        }
    }

    /// For each limit: wrong ones below it of all wrong, right ones below it of all right.
    fn report(&self, which: &str) -> String {
        let mut out = format!("{which}: confidence of right and wrong words, and of lines\n");
        for (what, all) in [("words", &self.words), ("lines", &self.lines)] {
            let wrong = all.iter().filter(|(_, right)| !right).count();
            let right = all.len() - wrong;
            for limit in [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8] {
                let below = |r: bool| all.iter().filter(|(s, ok)| *ok == r && *s < limit).count();
                out.push_str(&format!(
                    "  {what} below {limit:.1}: wrong {}/{wrong}, right {}/{right}\n",
                    below(false),
                    below(true),
                ));
            }
        }
        out
    }
}

/// The report: each run's misses and errors.
fn measure(lang: &str) -> Result<String, String> {
    let speech = speech::os().ok_or("no recogniser here")?;
    if !speech.request_access().is_ok_and(|a| a.can_capture()) {
        return Err("speech recognition is not allowed".to_owned());
    }
    if !speech.supports(lang) {
        return Err(format!("no on-device recogniser for {lang}"));
    }
    let lines = if lang == "ko" { KO } else { EN };
    let dir = std::env::temp_dir().join(format!("speech-names-{}", std::process::id()));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mine = words(lang);
    let mut out = String::new();
    // (names missed, names said, word errors, words said) without and with the words.
    let mut runs = [(0, 0, 0, 0); 2];
    let mut sure = [Sure::default(), Sure::default()];
    for (line, names) in lines {
        let samples = said(line, lang, &dir)?;
        for (at, words) in [&[][..], &mine[..]].into_iter().enumerate() {
            let got = heard(speech.as_ref(), lang, &samples, words);
            let text = got.text.clone();
            let missed = names.iter().filter(|n| !has(&text, n)).count();
            let (errors, units) = wer::errors(line, &text, lang);
            sure[at].add(line, &got, lang, errors > 0 || missed > 0);
            let run = &mut runs[at];
            *run = (
                run.0 + missed,
                run.1 + names.len(),
                run.2 + errors,
                run.3 + units,
            );
            let mark = if missed == 0 { "ok  " } else { "MISS" };
            let which = if at == 0 { "without" } else { "with   " };
            out.push_str(&format!("{mark} {which} | {line} | {text}\n"));
        }
    }
    let _ = std::fs::remove_dir_all(&dir);
    out.push_str(&sure[0].report(&format!("{lang} without words")));
    out.push_str(&sure[1].report(&format!("{lang} with words")));
    let rate = |a: usize, b: usize| 100.0 * a as f64 / b.max(1) as f64;
    for (at, (missed, names, errors, units)) in runs.iter().enumerate() {
        let which = if at == 0 {
            "without words"
        } else {
            "with words"
        };
        out.push_str(&format!(
            "{lang} {which}: names missed {missed}/{names} ({:.1}%), word errors {errors}/{units} \
             ({:.1}%)\n",
            rate(*missed, *names),
            rate(*errors, *units),
        ));
    }
    Ok(out)
}

/// Run again inside an app bundle that has Speech's usage description, and print its report.
fn bundled(lang: &str) -> Result<String, String> {
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    let root = std::env::temp_dir().join(format!("speech-names-{}.app", std::process::id()));
    let bin = root.join("Contents/MacOS");
    std::fs::create_dir_all(&bin).map_err(|e| e.to_string())?;
    std::fs::copy(&me, bin.join("speech-names")).map_err(|e| e.to_string())?;
    let plist = r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>ai.endue.desk.speech-names</string>
<key>CFBundleName</key><string>speech-names</string>
<key>CFBundleExecutable</key><string>speech-names</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
<key>NSSpeechRecognitionUsageDescription</key><string>Measures how well names are heard.</string>
</dict></plist>"#;
    std::fs::write(root.join("Contents/Info.plist"), plist).map_err(|e| e.to_string())?;
    let report: PathBuf = root.with_extension("txt");
    let ran = Command::new("open")
        .arg("-W")
        .arg("-n")
        .arg(&root)
        .arg("--args")
        .arg("--inside")
        .arg(&report)
        .arg(lang)
        .status()
        .map_err(|e| format!("open: {e}"))?;
    let text = std::fs::read_to_string(&report).unwrap_or_default();
    let _ = std::fs::remove_dir_all(&root);
    let _ = std::fs::remove_file(&report);
    if !ran.success() || text.is_empty() {
        return Err(format!("the bundled run ended with {ran} and no report"));
    }
    Ok(text)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let lang = |at: usize| args.get(at).cloned().unwrap_or_else(|| "ko".to_owned());
    if args.first().map(String::as_str) == Some("--inside") {
        let report = args.get(1).cloned().unwrap_or_default();
        let text = measure(&lang(2)).unwrap_or_else(|e| format!("failed: {e}\n"));
        let _ = std::fs::write(report, text);
        return;
    }
    let result = if cfg!(target_os = "macos") {
        bundled(&lang(0))
    } else {
        measure(&lang(0))
    };
    match result {
        Ok(text) => print!("{text}"),
        Err(e) => {
            eprintln!("speech_names: {e}");
            std::process::exit(1);
        }
    }
}
