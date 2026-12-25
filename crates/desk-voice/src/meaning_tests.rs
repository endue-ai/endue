//! The memory model (ADR 0994): pinned to its Hub commit, taken on its own unless the person said
//! no, and what a download of it that was cut short leaves. No test reaches the network.
use super::*;

fn meaning(dir: &Path) -> Arc<Voice> {
    Voice::meaning(dir.into())
}

#[test]
fn the_memory_model_is_pinned_to_its_hub_commit_and_taken_on_its_own() {
    let release = Release::initial(Kind::Meaning);
    assert!(release.validate(Kind::Meaning));
    let [file] = release.files.as_slice() else {
        panic!("one file");
    };
    assert_eq!(
        (file.name.as_str(), file.size, file.hash.len()),
        ("bekko-embedding-v1-a25m-Q8_0.gguf", 137_000_384, 64)
    );
    let latest = Release::latest(Kind::Meaning).unwrap();
    assert_eq!(latest, release, "never looked up");
    assert_eq!(
        Kind::Meaning.url(&release.revision, &file.name, true),
        "https://huggingface.co/hotchpotch/bekko-embedding-v1-a25m-GGUF/resolve/\
         e66a79ccc629ecce20a9c54c55bf3d5a8d7a4b13/bekko-embedding-v1-a25m-Q8_0.gguf"
    );
    let shipped: Release = serde_json::from_str(crate::MEANING_RELEASE).unwrap();
    assert_eq!(shipped, release);

    let dir = tempfile::tempdir().unwrap();
    let model = meaning(dir.path());
    assert!(!model.status().ask, "nobody is asked");
    assert!(
        model.status().undecided,
        "Settings says that it waits, not that it is off"
    );
    model.prepare(true);
    assert_eq!(
        model.status().phase,
        Phase::Idle,
        "nothing before it is taken"
    );
    assert!(model.take().unwrap() && model.status().local);
    assert!(!model.status().undecided);
    model.remove().unwrap();
    assert!(!model.status().undecided, "a no is an answer");
    assert!(!model.take().unwrap(), "removed, it stays away");
    assert!(!meaning(dir.path()).take().unwrap(), "after a restart too");
}

#[test]
fn a_part_of_the_memory_model_is_gone_on_from_until_the_person_says_no() {
    let part = |model: &Arc<Voice>, stop: bool| {
        let (root, person) = (model.root.clone(), Arc::clone(model));
        let version = model.status().version;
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
        model.status()
    };
    let dir = tempfile::tempdir().unwrap();
    let model = meaning(dir.path());
    assert!(model.take().unwrap());
    // The network went: what came stays, also for the desk's next run.
    let status = part(&model, false);
    assert_eq!((status.phase, status.received), (Phase::Error, 1024));
    assert_eq!(meaning(dir.path()).status().received, 1024);
    // The desk ended: the same.
    model.close();
    assert_eq!(meaning(dir.path()).status().received, 1024);
    // The person turned it off while it came: nothing stays.
    let model = meaning(dir.path());
    assert!(model.take().unwrap());
    let status = part(&model, true);
    assert_eq!((status.local, status.received), (false, 0));
    assert!(!model.take().unwrap());
}
