//! The practice window as the checks hold it: this same test program started once more, as an app
//! of another process is, and the lines it writes.

use std::io::{BufRead as _, BufReader};
use std::process::{Child, Command, Stdio};
#[cfg(target_os = "macos")]
use std::sync::Arc;
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::time::{Duration, Instant};

use desk_computer::Point;
#[cfg(target_os = "macos")]
use desk_computer::{Action, Control, Verdict, apps::AppOp};

use super::seen::{ALL_OF_IT, Seen, What};

/// Says that this start of the program is the window's, and where it goes: `120,90`.
const AS_WINDOW: &str = "DESK_PRACTICE_WINDOW";
/// The app's id, by which the desk lets an agent go on in it.
pub const APP: &str = "ai.endue.practice";
/// Where it goes unless told: not at the display's corner, so a missing offset shows.
const PLACE: (i16, i16) = (120, 90);
/// How long an act may take to reach the window, on a machine that builds something else too.
const PATIENCE: Duration = Duration::from_secs(10);
/// How long nothing more has to come for the window to have heard all.
const QUIET: Duration = Duration::from_millis(120);

pub struct Window {
    program: Child,
    lines: Receiver<Seen>,
    pub pid: i32,
    /// The window's own number, as `Computer::windows` has it.
    pub id: u32,
    /// Where its content starts on the screen.
    pub origin: Point,
}

/// Whether this start of the program is the window's.
pub fn is_the_window() -> bool {
    std::env::var_os(AS_WINDOW).is_some()
}

/// Where the window goes, from the top left of the screen.
pub fn place() -> (i16, i16) {
    let said = std::env::var(AS_WINDOW).unwrap_or_default();
    let (x, y) = said.split_once(',').unwrap_or_default();
    x.parse().ok().zip(y.parse().ok()).unwrap_or(PLACE)
}

/// End the window's program once whoever started it ends or lets it go, which closes its input.
pub fn ends_with_its_starter(leave: impl FnOnce() + Send + 'static) {
    std::thread::spawn(|| {
        let _ = std::io::copy(&mut std::io::stdin(), &mut std::io::sink());
        leave();
        std::process::exit(0);
    });
}

impl Window {
    pub fn open() -> Self {
        Self::open_at(PLACE)
    }

    pub fn open_at((x, y): (i16, i16)) -> Self {
        let mut program = Command::new(std::env::current_exe().expect("this program has a path"))
            .env(AS_WINDOW, format!("{x},{y}"))
            // As a menu starts an app on Linux: it is what tells which app a process is.
            .env("GIO_LAUNCHED_DESKTOP_FILE", format!("{APP}.desktop"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("the practice window starts");
        let said = program.stdout.take().expect("the window's lines are piped");
        let (sender, lines) = channel();
        std::thread::spawn(move || {
            for line in BufReader::new(said).lines().map_while(Result::ok) {
                match serde_json::from_str::<Seen>(&line).map(|seen| sender.send(seen)) {
                    Ok(Ok(())) => {}
                    Ok(Err(_)) => return,
                    Err(e) => eprintln!("not a line of the practice window's ({e}): {line}"),
                }
            }
        });
        let ready = lines
            .recv_timeout(PATIENCE)
            .expect("the practice window comes up");
        assert_eq!(ready.what, What::Ready);
        let window = Self {
            pid: i32::try_from(program.id()).expect("a pid fits"),
            id: ready.window,
            origin: Point::new(ready.x, ready.y),
            program,
            lines,
        };
        #[cfg(target_os = "macos")]
        window.comes_forward();
        window
    }

    /// Wait until its app is in front. It asks for that itself, and a Mac may leave it behind the
    /// terminal all the same: then it is asked for as the desk would.
    #[cfg(target_os = "macos")]
    fn comes_forward(&self) {
        let computer = desk_computer::os();
        let front = || computer.front_app().ok().flatten().map(|app| app.pid);
        let end = Instant::now() + Duration::from_secs(2);
        while Instant::now() < end {
            if front() == Some(self.pid) {
                return;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let (pid, op) = (self.pid, AppOp::Activate);
        let control = Control::new(Arc::clone(&computer), |_: &Action| Verdict::Allow);
        if let Err(e) = control.act(Action::App { pid, op }) {
            println!("practice: {}", e.message);
        }
    }

    /// Where on the screen a place in the window is.
    pub fn on_screen(&self, at: (i16, i16)) -> Point {
        Point::new(
            self.origin.x + f64::from(at.0),
            self.origin.y + f64::from(at.1),
        )
    }

    /// Whether a point of the screen is in it.
    pub fn holds(&self, at: Point) -> bool {
        let (x, y) = (at.x - self.origin.x, at.y - self.origin.y);
        let (width, height) = ALL_OF_IT;
        (0.0..f64::from(width)).contains(&x) && (0.0..f64::from(height)).contains(&y)
    }

    /// What reached the window since the last call: once `enough` says so and nothing more comes.
    pub fn heard(&self, enough: impl Fn(&[Seen]) -> bool) -> Vec<Seen> {
        let mut heard = Vec::new();
        let start = Instant::now();
        loop {
            let done = enough(&heard);
            let wait = if done { QUIET } else { Duration::from_secs(1) };
            match self.lines.recv_timeout(wait) {
                Ok(seen) => heard.push(seen),
                Err(RecvTimeoutError::Timeout) if done => break,
                Err(RecvTimeoutError::Timeout) if start.elapsed() < PATIENCE => {}
                Err(e) => panic!("the window heard only this ({e}): {heard:#?}"),
            }
        }
        heard
    }

    /// Wait for `enough` alone, while more is on its way.
    pub fn begins(&self, enough: impl Fn(&[Seen]) -> bool) -> Vec<Seen> {
        let mut heard = Vec::new();
        while !enough(&heard) {
            let next = self.lines.recv_timeout(PATIENCE);
            heard.push(next.unwrap_or_else(|e| panic!("only this ({e}): {heard:#?}")));
        }
        heard
    }

    /// What reached the window since the last call, when nothing should have.
    pub fn quiet(&self) -> Vec<Seen> {
        self.heard(|_| true)
    }
}

impl Drop for Window {
    fn drop(&mut self) {
        drop(self.program.stdin.take());
        let end = Instant::now() + Duration::from_secs(2);
        while Instant::now() < end {
            if matches!(self.program.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        let _ = self.program.kill();
        let _ = self.program.wait();
    }
}
