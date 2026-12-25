//! The line-end model comes on its own (ADR 0882): a yes is taken for the person unless they said
//! no; a failed download waits longer each time; and a download of it that does not end whole
//! leaves nothing behind. No test reaches the network.
use super::*;
use crate::fetch::{due, wait};

fn turn(dir: &Path) -> Arc<Voice> {
    Voice::turn(dir.into())
}

fn choice(dir: &Path, version: &str, local: bool) {
    let choice = json_choice(version, local);
    fs::write(dir.join("choice.json"), choice).unwrap();
}

fn json_choice(version: &str, local: bool) -> String {
    format!(r#"{{"version":"{version}","local":{local},"neverAsk":false}}"#)
}

#[test]
fn the_line_end_model_is_taken_on_its_own_unless_the_person_said_no() {
    let dir = tempfile::tempdir().unwrap();
    let model = turn(dir.path());
    let version = model.status().version;
    assert!(!model.status().local, "nothing chosen yet");
    assert!(model.take().unwrap(), "a new desk takes it");
    assert!(model.status().local);
    assert!(model.take().unwrap(), "and keeps taking it");
    assert!(
        turn(dir.path()).status().local,
        "the yes is kept across a restart"
    );

    // Turned off: the no holds, also across a restart, until it is turned on.
    model.choose(&version, Some(false), None).unwrap();
    assert!(!model.take().unwrap());
    assert!(!model.status().local);
    let again = turn(dir.path());
    assert!(!again.take().unwrap());
    assert!(!again.status().local);
    again.choose(&version, Some(true), None).unwrap();
    assert!(again.take().unwrap());

    // Removed: the same.
    again.remove().unwrap();
    assert!(!again.take().unwrap());
    assert!(!turn(dir.path()).take().unwrap());

    // A yes to an earlier version carries to this one; a no to it does not.
    let earlier = tempfile::tempdir().unwrap();
    choice(
        earlier.path(),
        "0123456789abcdef0123456789abcdef01234567",
        true,
    );
    let model = turn(earlier.path());
    assert!(!model.status().local, "the yes was to another version");
    assert!(model.take().unwrap());
    assert!(model.status().local);
    let refused = tempfile::tempdir().unwrap();
    choice(
        refused.path(),
        "0123456789abcdef0123456789abcdef01234567",
        false,
    );
    assert!(!turn(refused.path()).take().unwrap());

    // A choice file that cannot be read is no answer: the desk takes it.
    let broken = tempfile::tempdir().unwrap();
    fs::write(broken.path().join("choice.json"), "{").unwrap();
    assert!(turn(broken.path()).take().unwrap());
}

#[test]
fn a_failed_download_waits_longer_each_time_up_to_six_hours() {
    let minutes = |n: u32| wait(n).as_secs() / 60;
    assert_eq!(
        (0..=8).map(minutes).collect::<Vec<_>>(),
        [5, 5, 10, 20, 40, 80, 160, 320, 360]
    );
    assert_eq!(minutes(u32::MAX), 360);

    let dir = tempfile::tempdir().unwrap();
    let model = turn(dir.path());
    assert!(model.take().unwrap());
    let fail = |model: &Arc<Voice>| {
        held(&model.state).busy = true;
        model.maintain(false, |_, _| Err(io::Error::other("offline")));
    };
    fail(&model);
    fail(&model);
    fail(&model);
    let ago = |minutes: u64| Instant::now().checked_sub(Duration::from_secs(minutes * 60));
    {
        let mut s = held(&model.state);
        assert_eq!((s.failures, s.phase, s.busy), (3, Phase::Error, false));
        s.last_attempt = ago(19);
        assert!(!due(&s, false), "three failures wait 20 minutes");
        assert!(due(&s, true), "Retry does not wait");
        s.last_attempt = ago(21);
        assert!(due(&s, false));
    }
    held(&model.state).busy = true;
    model.maintain(false, |_, _| Ok(()));
    let s = held(&model.state);
    assert_eq!(
        (s.failures, s.phase),
        (0, Phase::Ready),
        "a whole download starts over"
    );
    assert!(!due(&s, true), "nothing to fetch once it is here");
}

#[test]
fn a_line_end_download_that_does_not_end_whole_leaves_nothing_but_the_speakers_resumes() {
    // Cut off, or stopped by the person turning it off (which stops its transfer).
    let part = |model: &Arc<Voice>, stop: bool| {
        let root = model.root.clone();
        let version = model.status().version;
        let person = Arc::clone(model);
        held(&model.state).busy = true;
        model.maintain(false, move |release, _| {
            let stage = release.stage(&root);
            fs::create_dir_all(&stage).unwrap();
            fs::write(stage.join(&release.files[0].name), [0_u8; 1024]).unwrap();
            if stop {
                person.choose(&version, Some(false), None).unwrap();
            }
            Err(io::Error::other("cut off"))
        });
        let s = held(&model.state);
        (s.release.stage(&model.root).exists(), s.phase)
    };
    for stop in [false, true] {
        let dir = tempfile::tempdir().unwrap();
        let model = turn(dir.path());
        assert!(model.take().unwrap());
        let (kept, phase) = part(&model, stop);
        assert!(
            !kept,
            "no part of the line-end model is kept (stopped: {stop})"
        );
        assert_eq!(model.status().received, 0);
        if !stop {
            assert_eq!(phase, Phase::Error);
        }
    }
    let dir = tempfile::tempdir().unwrap();
    let speaker = Voice::speaker(dir.path().into());
    let version = speaker.status().version;
    speaker.choose(&version, Some(true), None).unwrap();
    let (kept, phase) = part(&speaker, false);
    assert!(kept, "the speaker model's part stays, to go on from");
    assert_eq!(phase, Phase::Error);
}
