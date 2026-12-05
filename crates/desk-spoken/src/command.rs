//! What a heard line asks for, once the grammar has read it.

/// The language a line was heard in: the recogniser's, one at a time.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Lang {
    /// Korean.
    Ko,
    /// English.
    En,
}

/// An app the line named, found among the apps the caller listed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppRef {
    /// Its bundle id.
    pub bundle: String,
    /// The name the person reads.
    pub name: String,
}

/// Where a window goes or which one comes next.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowOp {
    /// Fill the left half of the display.
    LeftHalf,
    /// Fill the right half of the display.
    RightHalf,
    /// Fill the display.
    Full,
    /// Bring the next window forward.
    Next,
    /// Bring the previous window forward.
    Previous,
    /// Close the window in front.
    Close,
    /// Put the window in front away.
    Minimize,
}

/// A direction to scroll in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Dir {
    /// Towards the start.
    Up,
    /// Towards the end.
    Down,
}

/// How far a scroll goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Amount {
    /// One step.
    Step,
    /// All the way.
    End,
    /// On and on, until "stop".
    Keep,
}

/// A change to what was just dictated.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FixOp {
    /// Delete the last sentence.
    DeleteSentence,
    /// Hear the last word again.
    RetryWord,
}

/// An act on the computer itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SystemOp {
    /// Louder.
    VolumeUp,
    /// Quieter.
    VolumeDown,
    /// No sound.
    Mute,
    /// A brighter display.
    Brighter,
    /// A dimmer display.
    Dimmer,
    /// Lock the screen.
    Lock,
    /// Take a picture of the screen.
    Screenshot,
    /// Do Not Disturb on or off.
    DoNotDisturb(bool),
    /// The dark appearance on or off.
    DarkMode(bool),
    /// Start the computer again.
    Restart,
    /// End the login session.
    LogOut,
}

/// A command about listening itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ListenOp {
    /// Hear only the wake word from now on.
    Rest,
    /// Listen again.
    Wake,
    /// Show what was heard last.
    WhatHeard,
    /// Show what can be said here.
    WhatCanISay,
}

/// What a line asks for. A command runs without a model.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Command {
    /// Launch an app, or bring it forward.
    OpenApp(AppRef),
    /// Bring a running app forward.
    SwitchApp(AppRef),
    /// Quit an app; `None` is the app in front. Never a force quit.
    QuitApp(Option<AppRef>),
    /// Move, resize or change windows.
    Window(WindowOp),
    /// Number everything that can be pressed.
    ShowNumbers,
    /// Press what carries this number.
    Pick(u32),
    /// Lay a numbered grid over the screen.
    ShowGrid,
    /// Press the element with this name.
    Press(String),
    /// Scroll.
    Scroll(Dir, Amount),
    /// Do the last movement once more.
    More,
    /// Press a key or a chord, such as `cmd+s`.
    Keys(String),
    /// Start (`true`) or end dictation.
    Dictation(bool),
    /// Type this text.
    Type(String),
    /// Change what was just dictated.
    Fix(FixOp),
    /// Act on the computer itself.
    System(SystemOp),
    /// Change how Eris listens.
    Listen(ListenOp),
    /// Stop everything that runs, at once.
    Stop,
    /// Drop what waits for an answer.
    Cancel,
    /// Take back the last act.
    Undo,
    /// A verb an app's connector resolves, such as `tab.new`, with what it was said about.
    Verb(String, Option<String>),
    /// A phrase the person taught, and the lines it stands for.
    Learned(String, Vec<String>),
}
