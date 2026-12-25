//! The choice and the download it starts (lib.rs). No test reaches the network.
use super::*;
use std::sync::mpsc;

const GIB: u64 = 1024 * 1024 * 1024;
#[test]
fn a_poisoned_lock_still_answers() {
    let dir = tempfile::tempdir().unwrap();
    let hardware = Hardware {
        apple_silicon: true,
        memory: 8 * GIB,
    };
    let voice = Voice::open(dir.path().into(), hardware);
    let rev = voice.status().version;
    voice.choose(&rev, Some(true), None).unwrap();
    voice.state.lock().unwrap().phase = Phase::Ready;
    let approved = voice.approved_model();
    assert!(approved.is_some());

    poison(&voice.state);
    assert!(voice.status().local);
    assert_eq!(voice.approved_model(), approved);
    // The person can still take the voice back. Then this hardware has nothing to fetch.
    voice.choose(&rev, Some(false), None).unwrap();
    assert_eq!(voice.approved_model(), None);
    voice.prepare(true);
    assert!(!voice.status().local);
}
#[test]
fn only_apple_silicon_with_16_gib_is_asked() {
    for (apple_silicon, gb, ask) in [
        (true, 16, true),
        (true, 15, false),
        (false, 16, false),
        (false, 8, false),
    ] {
        let memory = gb * GIB;
        let hardware = Hardware {
            apple_silicon,
            memory,
        };
        assert_eq!(hardware.offer(), ask);
    }
}
#[test]
fn manual_selection_works_on_smaller_and_intel_macs_and_requires_a_ready_model() {
    let dir = tempfile::tempdir().unwrap();
    for apple_silicon in [true, false] {
        let voice = Voice::open(
            dir.path().into(),
            Hardware {
                apple_silicon,
                memory: 8 * GIB,
            },
        );
        let rev = voice.status().version;
        assert!(!voice.status().ask);
        voice.choose(&rev, Some(true), Some(true)).unwrap();
        assert!(voice.approved_model().is_none());
        voice.state.lock().unwrap().phase = Phase::Ready;
        assert_eq!(voice.approved_model(), Some(dir.path().join(&rev)));
        voice.choose(&rev, Some(false), None).unwrap();
        assert!(voice.approved_model().is_none() && voice.status().never_ask);
    }
}
#[test]
fn decisions_survive_restart_and_suppression_outlives_versions_and_manual_activation() {
    let dir = tempfile::tempdir().unwrap();
    let h = Hardware {
        apple_silicon: true,
        memory: 16 * GIB,
    };
    let restart = || Voice::open(dir.path().into(), h);
    let voice = restart();
    let rev = voice.status().version;
    assert!(voice.status().ask);
    voice.choose(&rev, Some(false), None).unwrap();
    assert!(!restart().status().ask);
    let voice = restart();
    voice.state.lock().unwrap().release.revision = "2".repeat(40);
    assert!(voice.status().ask);
    assert!(voice.choose(&rev, Some(true), None).is_err());
    let rev = voice.status().version;
    voice.choose(&rev, Some(false), Some(true)).unwrap();
    voice.choose(&rev, Some(true), None).unwrap();
    assert!(voice.status().local && voice.status().never_ask);
    assert!(voice.approved_model().is_none());
    voice.state.lock().unwrap().release.revision = "3".repeat(40);
    assert!(!voice.status().ask && !voice.status().local);
}

fn asked(dir: &Path) -> Arc<Voice> {
    let hardware = Hardware {
        apple_silicon: true,
        memory: 16 * GIB,
    };
    Voice::open(dir.into(), hardware)
}

/// `asked`, with a yes.
fn chosen(dir: &Path) -> Arc<Voice> {
    let voice = asked(dir);
    say(&voice, true);
    voice
}

fn say(voice: &Voice, local: bool) {
    let version = voice.status().version;
    voice.choose(&version, Some(local), None).unwrap();
}

fn refused() -> io::Error {
    io::Error::other("no download")
}

/// Download with `install`, in place of the network, on a thread of its own.
fn download(
    voice: &Arc<Voice>,
    install: impl Fn(&Transfer) -> io::Result<()> + Send + 'static,
) -> thread::JoinHandle<()> {
    held(&voice.state).busy = true;
    let this = Arc::clone(voice);
    thread::spawn(move || this.maintain(false, |_, transfer| install(transfer)))
}

#[test]
fn nothing_is_downloaded_without_a_yes() {
    let dir = tempfile::tempdir().unwrap();
    let voice = asked(dir.path());
    let quiet = |voice: &Arc<Voice>| {
        voice.prepare(false);
        voice.prepare(true);
        let s = held(&voice.state);
        !s.busy && s.checked.is_none() && s.phase == Phase::Idle
    };
    assert!(quiet(&voice));
    voice.later();
    assert!(quiet(&voice));
    let version = voice.status().version;
    voice.choose(&version, None, Some(true)).unwrap();
    assert!(quiet(&voice));
    say(&voice, false);
    assert!(quiet(&voice));
    assert_eq!(voice.status().received, 0);
}

#[test]
fn not_now_asks_again_in_the_next_run() {
    let dir = tempfile::tempdir().unwrap();
    let voice = asked(dir.path());
    assert!(voice.status().ask);
    voice.later();
    assert!(!voice.status().ask);
    assert!(asked(dir.path()).status().ask);
}

#[test]
fn taking_the_voice_back_stops_its_download() {
    let dir = tempfile::tempdir().unwrap();
    let voice = chosen(dir.path());
    let (tx, rx) = mpsc::channel();
    let running = download(&voice, move |transfer| {
        tx.send(()).unwrap();
        while !transfer.stopped() {
            thread::sleep(Duration::from_millis(5));
        }
        Err(refused())
    });
    rx.recv().unwrap();
    assert_eq!(voice.status().phase, Phase::Downloading);
    say(&voice, false);
    assert_eq!(voice.status().phase, Phase::Idle);
    running.join().unwrap();
    let s = held(&voice.state);
    assert!(!s.busy && s.phase == Phase::Idle && rx.try_recv().is_err());
}

#[test]
fn a_voice_chosen_again_while_its_download_stops_is_downloaded() {
    let dir = tempfile::tempdir().unwrap();
    let voice = chosen(dir.path());
    let (tx, rx) = mpsc::channel();
    let (go, on) = mpsc::channel::<()>();
    let running = download(&voice, move |transfer| {
        tx.send(()).unwrap();
        let _ = on.recv();
        if transfer.stopped() {
            return Err(refused());
        }
        Ok(())
    });
    rx.recv().unwrap();
    say(&voice, false);
    say(&voice, true);
    voice.prepare(true);
    go.send(()).unwrap();
    rx.recv().unwrap();
    go.send(()).unwrap();
    running.join().unwrap();
    assert!(voice.status().phase == Phase::Ready && !held(&voice.state).busy);
}

#[test]
fn the_download_ends_with_the_desk() {
    let dir = tempfile::tempdir().unwrap();
    let voice = chosen(dir.path());
    let (tx, rx) = mpsc::channel();
    let running = download(&voice, move |transfer| {
        tx.send(()).unwrap();
        while !transfer.stopped() {
            thread::sleep(Duration::from_millis(5));
        }
        Err(refused())
    });
    rx.recv().unwrap();
    voice.close();
    running.join().unwrap();
    voice.prepare(true);
    assert!(!held(&voice.state).busy && rx.try_recv().is_err());
    // The yes stays: the next run goes on once she speaks.
    assert!(asked(dir.path()).status().local);
}

#[cfg(not(target_os = "macos"))]
#[test]
fn off_macos_no_hardware_fits_the_local_voice() {
    // Its helper is a Mac's: Windows and Linux speak with the system's voice (ADR 0492).
    assert!(!Hardware::mac().offer());
}

#[test]
fn removing_during_a_download_waits_for_it_to_stop_and_leaves_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let voice = chosen(dir.path());
    let stage = held(&voice.state).release.stage(dir.path());
    let (tx, rx) = mpsc::channel();
    let (root, part) = (dir.path().to_path_buf(), stage.clone());
    let running = download(&voice, move |transfer| {
        // As the installer does: the lock held while the files are written.
        let lock = fs::File::create(root.join("download.lock"))?;
        lock.lock()?;
        fs::create_dir_all(&part)?;
        fs::write(part.join("model.safetensors"), b"part")?;
        tx.send(()).unwrap();
        while !transfer.stopped() {
            thread::sleep(Duration::from_millis(5));
        }
        Err(refused())
    });
    rx.recv().unwrap();
    voice.remove().unwrap();
    assert!(!stage.exists());
    assert!(!voice.status().local);
    assert_eq!(voice.status().phase, Phase::Idle);
    running.join().unwrap();
    assert!(!held(&voice.state).busy);
}

#[test]
fn the_speaker_model_is_pinned_to_its_release_asset() {
    let release = Release::initial(Kind::Speaker);
    assert!(release.validate(Kind::Speaker));
    let [file] = release.files.as_slice() else {
        panic!("one file");
    };
    assert_eq!(file.size, 39_593_766);
    assert_eq!(file.hash.len(), 64, "pinned by its SHA-256");
    assert_eq!(
        file.hash[..40],
        release.revision,
        "its version is its own hash"
    );
    assert_eq!(
        Release::latest(Kind::Speaker).unwrap(),
        release,
        "never looked up"
    );
    assert_eq!(
        Kind::Speaker.url(&release.revision, &file.name, true),
        "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/\
         3dspeaker_speech_eres2net_base_200k_sv_zh-cn_16k-common.onnx"
    );
}

#[test]
fn the_speaker_model_is_never_asked_at_start_and_comes_only_after_a_yes() {
    let dir = tempfile::tempdir().unwrap();
    let model = Voice::speaker(dir.path().into());
    assert!(!model.status().ask, "Settings asks, not the start");
    model.prepare(false);
    model.prepare(true);
    {
        let s = held(&model.state);
        assert!(!s.busy && s.checked.is_none() && s.phase == Phase::Idle);
    }
    say(&model, true);
    assert!(model.status().local);
    assert!(
        model.approved_model().is_none(),
        "nothing is used before it came whole"
    );
    assert!(!Voice::speaker(dir.path().into()).status().ask);
}

#[test]
fn the_turn_model_is_pinned_to_its_hub_commit_and_prepare_alone_takes_no_yes() {
    let release = Release::initial(Kind::Turn);
    assert!(release.validate(Kind::Turn));
    let [file] = release.files.as_slice() else {
        panic!("one file");
    };
    assert_eq!(
        (file.name.as_str(), file.size, file.hash.len()),
        ("smart-turn-v3.2-gpu.onnx", 32_411_198, 64)
    );
    assert_eq!(
        Release::latest(Kind::Turn).unwrap(),
        release,
        "never looked up"
    );
    assert_eq!(
        Kind::Turn.url(&release.revision, &file.name, true),
        "https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/\
         f766f81d3cfdf7737ac64aad813d91bbfd56bf93/smart-turn-v3.2-gpu.onnx"
    );
    assert_eq!(
        serde_json::from_str::<Release>(crate::TURN_RELEASE).unwrap(),
        release
    );
    let dir = tempfile::tempdir().unwrap();
    let model = Voice::turn(dir.path().into());
    assert!(
        !model.status().ask,
        "nobody is asked: the desk takes it (take)"
    );
    model.prepare(true);
    assert!(model.approved_model().is_none());
}
