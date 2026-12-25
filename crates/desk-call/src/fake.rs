//! A telephone line and her microphone in memory: the test says how the call stands and hears what
//! she says.

use std::sync::{Arc, Mutex, MutexGuard};

use desk_bridge::CallNeed;
use desk_sys::audio::fake_out::FakeOutput;
use desk_sys::audio::speaker::OutputDevice;
use desk_sys::{Error, ErrorCode};

use crate::line::{Line, Look};
use crate::mic::Mic;

pub struct FakeLine {
    look: Mutex<Look>,
    needs: Mutex<Vec<CallNeed>>,
    dialled: Mutex<Vec<String>>,
    hung_up: Mutex<usize>,
    fails: Mutex<Option<Error>>,
    /// Where her voice goes.
    pub out: Arc<FakeOutput>,
}

impl Default for FakeLine {
    fn default() -> Self {
        Self {
            look: Mutex::new(Look::Gone),
            needs: Mutex::default(),
            dialled: Mutex::default(),
            hung_up: Mutex::default(),
            fails: Mutex::default(),
            out: Arc::new(FakeOutput::new()),
        }
    }
}

impl FakeLine {
    /// The call stands so from now on.
    pub fn stands(&self, look: Look) {
        *lock(&self.look) = look;
    }

    pub fn lacks(&self, needs: Vec<CallNeed>) {
        *lock(&self.needs) = needs;
    }

    /// The next number is not dialled.
    pub fn fail_next(&self, error: Error) {
        *lock(&self.fails) = Some(error);
    }

    pub fn dialled(&self) -> Vec<String> {
        lock(&self.dialled).clone()
    }

    pub fn hung_up(&self) -> usize {
        *lock(&self.hung_up)
    }
}

impl Line for FakeLine {
    fn needs(&self) -> Vec<CallNeed> {
        lock(&self.needs).clone()
    }

    fn dial(&self, number: &str) -> Result<(), Error> {
        if let Some(error) = lock(&self.fails).take() {
            return Err(error);
        }
        lock(&self.dialled).push(number.to_owned());
        *lock(&self.look) = Look::Calling;
        Ok(())
    }

    fn look(&self) -> Look {
        *lock(&self.look)
    }

    fn hang_up(&self) {
        *lock(&self.hung_up) += 1;
        *lock(&self.look) = Look::Gone;
    }

    fn voice(&self) -> Arc<dyn OutputDevice> {
        Arc::clone(&self.out) as Arc<dyn OutputDevice>
    }
}

/// Her microphone in memory.
#[derive(Default)]
pub struct FakeMic {
    /// Everything asked of it, in order.
    did: Mutex<Vec<&'static str>>,
    broken: bool,
    /// Whether the call app listens to it; `None` when nothing tells.
    pub taken: Mutex<Option<bool>>,
}

impl FakeMic {
    /// One that cannot be opened.
    pub fn broken() -> Self {
        Self {
            broken: true,
            ..Self::default()
        }
    }

    fn did(&self, what: &'static str) {
        lock(&self.did).push(what);
    }

    pub fn all(&self) -> Vec<&'static str> {
        lock(&self.did).clone()
    }
}

impl Mic for FakeMic {
    fn works(&self) -> bool {
        !self.broken && !self.all().contains(&"fails")
    }

    fn open(&self) -> Result<String, Error> {
        self.did("open");
        match self.broken {
            true => Err(Error::new(ErrorCode::IoError, "no microphone")),
            false => Ok("Eris (endue)".to_owned()),
        }
    }

    fn close(&self) {
        self.did("close");
    }

    fn taken(&self) -> Option<bool> {
        *lock(&self.taken)
    }

    fn fails(&self) {
        self.did("fails");
    }

    fn own(&self) -> Option<String> {
        Some("Desk Microphone".to_owned())
    }

    fn other_side(&self) -> Option<i32> {
        Some(77)
    }

    fn voice(&self) -> Arc<dyn OutputDevice> {
        Arc::new(FakeOutput::new())
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}
