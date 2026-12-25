//! The hand-off under the model checker (`just test-loom`): each model runs its threads in every
//! order they can run in. Threads that wait for each other for good fail it.
#![cfg(loom)]

use std::time::Instant;

use desk_handoff::{Queue, Retired};
use loom::model;
use loom::sync::{Arc, Mutex};
use loom::thread::{JoinHandle, spawn};

/// A frame. Its scene is the one texture it draws.
#[derive(Clone, Copy, Debug)]
struct Frame {
    n: u64,
    slot: u64,
    scene: Option<u64>,
}

impl desk_handoff::Frame for Frame {
    type Slot = u64;

    fn slot(&self) -> u64 {
        self.slot
    }

    fn brings_scene(&self) -> bool {
        self.scene.is_some()
    }
}

fn scene(n: u64, slot: u64) -> Frame {
    let scene = Some(0);
    Frame { n, slot, scene }
}

fn pictures(n: u64, slot: u64) -> Frame {
    let scene = None;
    Frame { n, slot, scene }
}

type Frames = Arc<Queue<Frame, ()>>;

fn queue() -> Frames {
    Arc::new(Queue::new(()))
}

/// When a frame is due. The model has no clock: the wait for it ends at any moment.
fn due(_: u64, (): &()) -> Instant {
    Instant::now()
}

/// Hand `frames` while a thread draws, until it drew the last scene of them and the last pictures,
/// painted just before the last frame was handed. The frames it drew.
fn drawn(frames: &[Frame]) -> Vec<u64> {
    let (queue, painted) = (queue(), Arc::new(Mutex::new(0)));
    let last = frames.len() as u64;
    let last_scene = frames.iter().rfind(|f| f.scene.is_some()).map(|f| f.n);
    let (theirs, pictures) = (Arc::clone(&queue), Arc::clone(&painted));
    let drawer = spawn(move || {
        let mut drawn = Vec::new();
        while let Some(frame) = theirs.next(due) {
            drawn.push(frame.n);
            let newest = *pictures.lock().unwrap() == last;
            if newest && last_scene.is_none_or(|n| drawn.contains(&n)) {
                break;
            }
        }
        drawn
    });
    for frame in frames {
        *painted.lock().unwrap() = frame.n;
        queue.hand(*frame);
    }
    let drawn = drawer.join().unwrap();
    assert!(drawn.is_sorted(), "{drawn:?} of {frames:?}");
    drawn
}

#[test]
fn every_frame_handed_is_drawn_or_a_later_one_takes_its_place() {
    let orders = [
        vec![scene(1, 1), scene(2, 1)],
        vec![scene(1, 1), scene(2, 2)],
        vec![scene(1, 1), scene(2, 2), scene(3, 2)],
        vec![scene(1, 1), scene(2, 2), scene(3, 3)],
    ];
    for frames in orders {
        model(move || {
            let drawn = drawn(&frames);
            for (at, frame) in frames.iter().enumerate() {
                let later = &frames[at + 1..];
                // Its slot's, or the two that may wait.
                let placed = later.iter().any(|f| f.slot == frame.slot) || later.len() >= 2;
                let ok = placed || drawn.contains(&frame.n);
                assert!(ok, "{frame:?} was dropped: {drawn:?} of {frames:?}");
            }
        });
    }
}

#[test]
fn a_stop_while_the_other_thread_waits_always_ends_with_or_without_a_frame_waiting() {
    for waiting in 0..=2 {
        model(move || {
            let queue = queue();
            let theirs = Arc::clone(&queue);
            let drawer = spawn(move || while theirs.next(due).is_some() {});
            for n in 1..=waiting {
                queue.hand(scene(n, n));
            }
            queue.stop();
            drawer.join().unwrap();
        });
    }
}

#[test]
fn a_frame_of_the_pictures_alone_never_takes_a_waiting_scenes_place() {
    let orders = [
        vec![scene(1, 1), pictures(2, 1)],
        vec![scene(1, 1), pictures(2, 2), pictures(3, 3)],
        vec![pictures(1, 1), scene(2, 2), pictures(3, 2)],
        vec![scene(1, 1), scene(2, 2), pictures(3, 2)],
    ];
    for frames in orders {
        model(move || {
            let drawn = drawn(&frames);
            for frame in frames.iter().filter(|f| f.scene.is_some()) {
                let ok = drawn.contains(&frame.n);
                assert!(ok, "{frame:?} was dropped: {drawn:?} of {frames:?}");
            }
        });
    }
}

/// What the shell's threads share of the one picture of this desk (`composed.rs`).
struct Desk {
    /// The texture a scene laid out now draws.
    picture: u64,
    /// The scene is to be laid out again.
    dirty: bool,
    retired: Retired<u64>,
    /// The textures freed.
    freed: Vec<u64>,
    /// What happened to the textures and the frames, in order.
    log: Vec<Said>,
}

#[derive(PartialEq)]
enum Said {
    Retired(u64),
    Handed(u64),
}

impl Desk {
    /// A paint of a new size goes to texture `to`, on any thread.
    fn paint(&mut self, to: u64) {
        let old = std::mem::replace(&mut self.picture, to);
        self.log.push(Said::Retired(old));
        self.retired.retire(old);
        self.dirty = true;
    }

    /// Frame `n` draws texture `scene`.
    fn draw(&mut self, scene: u64, n: u64) {
        let there = !self.freed.contains(&scene);
        assert!(there, "frame {n} draws texture {scene}, which is gone");
        let freed = self.retired.drawn(n);
        self.freed.extend(freed);
        let retired = (self.log.iter())
            .take_while(|said| **said != Said::Handed(n))
            .filter_map(|said| match said {
                Said::Retired(texture) => Some(*texture),
                Said::Handed(_) => None,
            });
        let retired: Vec<u64> = retired.collect();
        assert_eq!(self.freed, retired, "frame {n} frees what retired before");
    }
}

/// The thread that lays scenes out (`compose.rs`, `frame.rs`).
struct Window {
    desk: Arc<Mutex<Desk>>,
    queue: Frames,
    scene: u64,
    n: u64,
    /// The times more it takes the desk before a paint comes.
    paint: Option<u32>,
}

/// More times than a window takes the desk in a model.
const TIMES: u32 = 8;

impl Window {
    /// Its first frame is handed. A paint of a new size comes once it took the desk `paint` times.
    fn new(paint: u32) -> Window {
        let desk = Desk {
            picture: 1,
            dirty: true,
            retired: Retired::default(),
            freed: Vec::new(),
            log: Vec::new(),
        };
        let mut window = Window {
            desk: Arc::new(Mutex::new(desk)),
            queue: queue(),
            scene: 0,
            n: 0,
            paint: None,
        };
        window.frame();
        window.paint = Some(paint);
        window
    }

    /// Take the desk. The paint comes on a third thread, which takes the desk once, before some time
    /// this thread does. So this thread makes it, at each of those times in turn: a model with the
    /// third thread runs for minutes.
    fn take(&mut self) -> Arc<Mutex<Desk>> {
        if self.paint == Some(0) {
            self.desk.lock().unwrap().paint(2);
        }
        self.paint = self.paint.and_then(|times| times.checked_sub(1));
        Arc::clone(&self.desk)
    }

    /// Lay the scene out again.
    fn lay_out(&mut self) {
        let desk = self.take();
        let mut desk = desk.lock().unwrap();
        self.scene = desk.picture;
        desk.dirty = false;
        desk.retired.laid_out();
    }

    /// Hand a frame, its scene laid out again when something changed.
    fn frame(&mut self) {
        let dirty = self.take().lock().unwrap().dirty;
        if dirty {
            self.lay_out();
        }
        self.n += 1;
        let brings = {
            let desk = self.take();
            let mut desk = desk.lock().unwrap();
            desk.log.push(Said::Handed(self.n));
            desk.retired.handed(self.n)
        };
        self.queue.hand(Frame {
            n: self.n,
            slot: self.n,
            scene: brings.then_some(self.scene),
        });
    }

    /// A thread that draws what is handed (`render_thread.rs`).
    fn drawer(&self) -> JoinHandle<()> {
        let (desk, queue) = (Arc::clone(&self.desk), Arc::clone(&self.queue));
        spawn(move || {
            let mut last = None;
            while let Some(frame) = queue.next(due) {
                last = frame.scene.or(last);
                let scene = last.expect("a thread's first frame brings a scene");
                desk.lock().unwrap().draw(scene, frame.n);
            }
        })
    }

    fn stop(&self, drawer: JoinHandle<()>) {
        self.queue.stop();
        drawer.join().unwrap();
    }
}

#[test]
fn a_texture_is_released_only_after_a_frame_handed_since_it_retired_is_drawn_and_is_released_then()
{
    for paint in 0..TIMES {
        model(move || {
            let mut window = Window::new(paint);
            let drawer = window.drawer();
            window.frame();
            window.frame();
            window.stop(drawer);
        });
    }
    // A press, which goes by where things are now, lays the scene out between two frames.
    model(|| {
        let mut window = Window::new(0);
        let drawer = window.drawer();
        window.lay_out();
        window.frame();
        window.frame();
        window.stop(drawer);
    });
}

#[test]
fn what_a_lost_device_takes_with_it_goes_once_and_the_next_thread_starts_from_a_scene() {
    for paint in 0..TIMES {
        model(move || {
            let mut window = Window::new(paint);
            let drawer = window.drawer();
            window.frame();
            // As `recover.rs` does: the thread stops, then what it drew with is made again.
            window.stop(drawer);
            {
                let desk = window.take();
                let mut desk = desk.lock().unwrap();
                let gone = desk.retired.forget();
                desk.freed.extend(gone);
                desk.dirty = true;
            }
            window.queue = queue();
            let drawer = window.drawer();
            window.frame();
            window.stop(drawer);
        });
    }
}
