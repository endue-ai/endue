//! A scripted tracker, for tests here and in the crates above: it hands its script's frames to
//! `on_frame` in order on a thread of its own, then waits until it is stopped (or ends as the
//! script says). It follows the OS tracker's rules: nothing starts before the grant, and there is
//! at most one camera.

use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;

use super::{Authorization, End, Frame, OnEnd, OnFrame, Tracker, Tracking};
use crate::{Error, ErrorCode};

/// A `Tracker` over a script of frames. Starts `Authorized` with a camera.
pub struct FakeTracker {
    authorization: Mutex<Authorization>,
    answer: Authorization,
    camera: bool,
    script: Vec<Frame>,
    end: Option<End>,
    running: Arc<AtomicUsize>,
    started: AtomicUsize,
    fps: AtomicU32,
}

impl Default for FakeTracker {
    fn default() -> Self {
        Self::new()
    }
}

impl FakeTracker {
    pub fn new() -> Self {
        Self {
            authorization: Mutex::new(Authorization::Authorized),
            answer: Authorization::Authorized,
            camera: true,
            script: Vec::new(),
            end: None,
            running: Arc::default(),
            started: AtomicUsize::new(0),
            fps: AtomicU32::new(0),
        }
    }

    /// The frames each tracking hands over, in order.
    pub fn with_frames(mut self, frames: Vec<Frame>) -> Self {
        self.script = frames;
        self
    }

    /// End by itself after the script, as a camera that vanished or a grant taken back does.
    pub fn ending(mut self, end: End) -> Self {
        self.end = Some(end);
        self
    }

    pub fn with_authorization(self, authorization: Authorization) -> Self {
        *lock(&self.authorization) = authorization;
        self
    }

    /// What the person answers the prompt `request_access` shows.
    pub fn with_answer(mut self, answer: Authorization) -> Self {
        self.answer = answer;
        self
    }

    /// A computer without a camera.
    pub fn without_camera(mut self) -> Self {
        self.camera = false;
        self
    }

    /// Trackings started and not yet ended.
    pub fn running(&self) -> usize {
        self.running.load(Ordering::SeqCst)
    }

    /// Trackings started so far.
    pub fn started(&self) -> usize {
        self.started.load(Ordering::SeqCst)
    }

    /// The frames a second the last tracking was started with.
    pub fn last_fps(&self) -> u32 {
        self.fps.load(Ordering::SeqCst)
    }
}

impl Tracker for FakeTracker {
    fn has_camera(&self) -> bool {
        self.camera
    }

    fn authorization(&self) -> Authorization {
        *lock(&self.authorization)
    }

    fn request_access(&self) -> Result<Authorization, Error> {
        let mut authorization = lock(&self.authorization);
        if *authorization == Authorization::NotDetermined {
            *authorization = self.answer;
        }
        Ok(*authorization)
    }

    fn start(
        &self,
        fps: u32,
        mut on_frame: OnFrame,
        on_end: OnEnd,
    ) -> Result<Box<dyn Tracking>, Error> {
        if self.authorization() != Authorization::Authorized {
            let denied = "the camera is not granted";
            return Err(Error::new(ErrorCode::PermissionDenied, denied));
        }
        if !self.camera {
            return Err(Error::new(
                ErrorCode::NotFound,
                "this computer has no camera",
            ));
        }
        self.started.fetch_add(1, Ordering::SeqCst);
        self.fps.store(super::fps(fps), Ordering::SeqCst);
        self.running.fetch_add(1, Ordering::SeqCst);
        let (stop, stopped) = mpsc::channel::<()>();
        let frames = self.script.clone();
        let end = self.end.clone();
        let running = Arc::clone(&self.running);
        thread::spawn(move || {
            for frame in frames {
                if stopped.try_recv().is_ok() {
                    return finish(&running, on_end, End::Stopped);
                }
                on_frame(frame);
            }
            let ended = match end {
                Some(end) => end,
                None => {
                    // A stop, or the tracking dropped: either way it was stopped.
                    let _ = stopped.recv();
                    End::Stopped
                }
            };
            finish(&running, on_end, ended);
        });
        Ok(Box::new(FakeTracking { stop: Some(stop) }))
    }
}

fn finish(running: &AtomicUsize, on_end: OnEnd, end: End) {
    running.fetch_sub(1, Ordering::SeqCst);
    on_end(end);
}

struct FakeTracking {
    stop: Option<mpsc::Sender<()>>,
}

impl Tracking for FakeTracking {
    fn stop(mut self: Box<Self>) {
        self.stop.take().map(|stop| stop.send(()));
    }
}

impl Drop for FakeTracking {
    fn drop(&mut self) {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}
