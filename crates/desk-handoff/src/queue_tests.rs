//! The queue's rules, on real threads.

use std::sync::{Arc, mpsc};
use std::time::{Duration, Instant};

use super::{Frame, Queue};

/// A frame for `slot`, with a scene or of the pictures alone.
#[derive(Debug, PartialEq)]
struct Handed {
    slot: u32,
    scene: bool,
    n: u32,
}

impl Frame for Handed {
    type Slot = u32;

    fn slot(&self) -> u32 {
        self.slot
    }

    fn brings_scene(&self) -> bool {
        self.scene
    }
}

fn scene(n: u32, slot: u32) -> Handed {
    Handed {
        slot,
        scene: true,
        n,
    }
}

fn pictures(n: u32, slot: u32) -> Handed {
    Handed {
        slot,
        scene: false,
        n,
    }
}

/// The frames that wait once `frames` were handed, oldest first.
fn waiting(frames: impl IntoIterator<Item = Handed>) -> Vec<u32> {
    let queue = Queue::new(());
    for frame in frames {
        queue.hand(frame);
    }
    let mut waiting = Vec::new();
    while !queue.lock().waiting.is_empty() {
        waiting.extend(queue.next(|_, ()| Instant::now()).map(|frame| frame.n));
    }
    waiting
}

#[test]
fn a_frame_for_the_slot_of_the_one_waiting_replaces_it() {
    assert_eq!(waiting([scene(1, 1), scene(2, 1)]), [2]);
    assert_eq!(waiting([scene(1, 1), scene(2, 2), scene(3, 2)]), [1, 3]);
    assert_eq!(waiting([pictures(1, 1), scene(2, 1)]), [2]);
    assert_eq!(waiting([pictures(1, 1), pictures(2, 1)]), [2]);
}

#[test]
fn a_frame_for_the_next_slot_waits_behind_the_one_waiting() {
    assert_eq!(waiting([scene(1, 1), scene(2, 2)]), [1, 2]);
    assert_eq!(waiting([pictures(1, 1), scene(2, 2)]), [1, 2]);
}

#[test]
fn at_most_two_frames_wait_and_the_oldest_goes() {
    assert_eq!(waiting([scene(1, 1), scene(2, 2), scene(3, 3)]), [2, 3]);
    let many = (1..=9).map(|n| scene(n, n));
    assert_eq!(waiting(many), [8, 9]);
}

#[test]
fn a_frame_of_the_pictures_alone_goes_for_a_scene_that_waits() {
    assert_eq!(waiting([scene(1, 1), pictures(2, 1)]), [1]);
    assert_eq!(waiting([scene(1, 1), pictures(2, 2)]), [1]);
    assert_eq!(
        waiting([pictures(1, 1), scene(2, 2), pictures(3, 2)]),
        [1, 2]
    );
}

#[test]
fn a_frame_comes_at_the_time_its_slot_is_due_which_is_asked_once() {
    let queue = Queue::new(Duration::from_millis(30));
    queue.hand(scene(1, 7));
    let started = Instant::now();
    let mut asked = Vec::new();
    let frame = queue.next(|slot, every| {
        asked.push(slot);
        started + *every
    });
    assert_eq!(frame, Some(scene(1, 7)));
    assert_eq!(asked, [7]);
    assert!(started.elapsed() >= Duration::from_millis(30));
}

#[test]
fn a_frame_that_replaces_the_one_waiting_for_its_time_comes_in_its_place() {
    let queue = Arc::new(Queue::new(()));
    queue.hand(scene(1, 1));
    let (asked, waits) = mpsc::channel();
    let theirs = Arc::clone(&queue);
    let next = std::thread::spawn(move || {
        theirs.next(|_, ()| {
            let _ = asked.send(());
            Instant::now() + Duration::from_millis(50)
        })
    });
    waits.recv().unwrap();
    queue.hand(scene(2, 1));
    assert_eq!(next.join().unwrap(), Some(scene(2, 1)));
}

#[test]
fn a_stop_ends_the_wait_for_a_frame_and_for_a_frames_time() {
    for frame in [None, Some(scene(1, 1))] {
        let queue = Arc::new(Queue::new(()));
        if let Some(frame) = frame {
            queue.hand(frame);
        }
        let theirs = Arc::clone(&queue);
        let next = std::thread::spawn(move || {
            theirs.next(|_, ()| Instant::now() + Duration::from_secs(10))
        });
        std::thread::sleep(Duration::from_millis(20));
        queue.stop();
        assert_eq!(next.join().unwrap(), None);
    }
}

#[test]
fn a_stopped_queue_gives_out_no_frame_that_waited() {
    let queue = Queue::new(());
    queue.hand(scene(1, 1));
    queue.stop();
    assert_eq!(queue.next(|_, ()| Instant::now()), None);
}

#[test]
fn what_the_threads_share_beside_the_frames_is_read_and_changed_through_the_queue() {
    let queue: Queue<Handed, u32> = Queue::new(1);
    queue.with(|state| *state += 1);
    assert_eq!(queue.with(|state| *state), 2);
}
