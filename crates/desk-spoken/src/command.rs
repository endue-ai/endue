//! What a heard line asks for, once the grammar has read it.

/// The language a line was heard in: the recogniser's, one at a time. The desk's six (ADR 0458).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Lang {
    /// Korean.
    Ko,
    /// English.
    En,
    /// Japanese.
    Ja,
    /// Chinese (Simplified).
    Zh,
    /// French.
    Fr,
    /// German.
    De,
}

impl Lang {
    /// Every language, in the order the desk lists them.
    pub const ALL: [Lang; 6] = [Lang::En, Lang::Ko, Lang::Ja, Lang::Zh, Lang::Fr, Lang::De];

    /// Its code: `ko`, `en`, `ja`, `zh`, `fr` or `de`.
    pub fn code(self) -> &'static str {
        match self {
            Lang::Ko => "ko",
            Lang::En => "en",
            Lang::Ja => "ja",
            Lang::Zh => "zh",
            Lang::Fr => "fr",
            Lang::De => "de",
        }
    }

    /// The language a code names, or `None` for one the desk does not speak.
    pub fn from_code(code: &str) -> Option<Lang> {
        Lang::ALL.into_iter().find(|lang| lang.code() == code)
    }

    /// Whether its lines are written without spaces between words.
    pub(crate) fn unspaced(self) -> bool {
        matches!(self, Lang::Ja | Lang::Zh)
    }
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

/// How a press is made.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Click {
    /// One click of the left button.
    Once,
    /// Two, which open what one selects.
    Double,
    /// One of the right button, which shows a menu.
    Right,
}

/// Where a click lands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Spot {
    /// Where the pointer is; while numbers are on screen, on the one said next.
    Here,
    /// On what carries this number.
    Number(u32),
    /// On the element with this name.
    Named(String),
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
    /// Click with the mouse. A press on a number or a name is [`Command::Pick`] or
    /// [`Command::Press`].
    Click(Click, Spot),
    /// Drag what carries the first number to the second.
    Drag(u32, u32),
    /// Take hold of what carries this number; the number said next is where it goes.
    Grab(u32),
    /// Let go, at this number, of what is held.
    Drop(u32),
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
    /// Stop what acts on the computer, at once.
    Stop,
    /// Stop everything that acts for the person: her turn, her workers, routines, agents' runs
    /// she started and the computer, and hold routine starts until they resume (JV-10).
    StopAll,
    /// Let everything that was stopped go on again.
    ResumeAll,
    /// Go on with her answer from where the person cut in (JV-02c); while everything is halted
    /// the grammar reads the same words as [`Command::ResumeAll`]. It goes to her, not the computer.
    GoOn,
    /// Say her last answer again (JV-02c). It goes to her, not the computer.
    SayAgain,
    /// Drop what waits for an answer.
    Cancel,
    /// Take back the last act.
    Undo,
    /// A verb an app's connector resolves, such as `tab.new`, with what it was said about.
    Verb(String, Option<String>),
    /// A phrase the person taught, and the lines it stands for.
    Learned(String, Vec<String>),
    /// "그건 X라고 해": what was just heard wrong is X, from now on (ADR 0696).
    Meant(String),
}
