//! The English rules. Every language's file says the same commands (a test compares them): a
//! new command is a row in each.

use super::{Make, Rule, bare};
use crate::{Amount, Command, Dir, FixOp, ListenOp, Opening, SystemOp, WindowOp};

const fn rule(pattern: &'static str, make: Make) -> Rule {
    Rule { pattern, make }
}

pub(super) const RULES: &[Rule] = &[
    rule("stop", Make::Just(|| Command::Stop)),
    rule("stop everything", Make::Just(|| Command::StopAll)),
    rule("stop all", Make::Just(|| Command::StopAll)),
    rule("stop it all", Make::Just(|| Command::StopAll)),
    rule("halt everything", Make::Just(|| Command::StopAll)),
    rule("resume", Make::Just(|| Command::ResumeAll)),
    rule("resume everything", Make::Just(|| Command::ResumeAll)),
    rule("resume all", Make::Just(|| Command::ResumeAll)),
    rule("go on", Make::Just(|| Command::GoOn)),
    rule("carry on", Make::Just(|| Command::GoOn)),
    rule("continue", Make::Just(|| Command::GoOn)),
    rule("keep going", Make::Just(|| Command::GoOn)),
    rule("say that again", Make::Just(|| Command::SayAgain)),
    rule("say it again", Make::Just(|| Command::SayAgain)),
    rule("repeat that", Make::Just(|| Command::SayAgain)),
    rule("come again", Make::Just(|| Command::SayAgain)),
    rule("cancel", Make::Just(|| Command::Cancel)),
    rule("take that back", Make::Just(|| Command::Undo)),
    rule("revert that", Make::Just(|| Command::Undo)),
    rule("numbers", Make::Just(|| Command::ShowNumbers)),
    rule("show numbers", Make::Just(|| Command::ShowNumbers)),
    rule("grid", Make::Just(|| Command::ShowGrid)),
    rule("show grid", Make::Just(|| Command::ShowGrid)),
    rule(
        "scroll down",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Step)),
    ),
    rule(
        "down",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Step)),
    ),
    rule(
        "scroll up",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Step)),
    ),
    rule("up", Make::Just(|| Command::Scroll(Dir::Up, Amount::Step))),
    rule(
        "scroll to bottom",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::End)),
    ),
    rule(
        "bottom",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::End)),
    ),
    rule(
        "scroll to top",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::End)),
    ),
    rule("top", Make::Just(|| Command::Scroll(Dir::Up, Amount::End))),
    rule(
        "keep scrolling down",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Keep)),
    ),
    rule(
        "keep scrolling up",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Keep)),
    ),
    rule("more", Make::Just(|| Command::More)),
    rule("again", Make::Just(|| Command::More)),
    rule(
        "left half",
        Make::Just(|| Command::Window(WindowOp::LeftHalf)),
    ),
    rule(
        "right half",
        Make::Just(|| Command::Window(WindowOp::RightHalf)),
    ),
    rule(
        "full screen",
        Make::Just(|| Command::Window(WindowOp::Full)),
    ),
    rule(
        "next window",
        Make::Just(|| Command::Window(WindowOp::Next)),
    ),
    rule(
        "previous window",
        Make::Just(|| Command::Window(WindowOp::Previous)),
    ),
    rule(
        "close window",
        Make::Just(|| Command::Window(WindowOp::Close)),
    ),
    rule(
        "minimize",
        Make::Just(|| Command::Window(WindowOp::Minimize)),
    ),
    rule("quit this app", Make::Just(|| Command::QuitApp(None))),
    rule("copy", Make::Just(|| Command::Keys("cmd+c".into()))),
    rule("paste", Make::Just(|| Command::Keys("cmd+v".into()))),
    rule("cut", Make::Just(|| Command::Keys("cmd+x".into()))),
    rule("undo", Make::Just(|| Command::Keys("cmd+z".into()))),
    rule("redo", Make::Just(|| Command::Keys("cmd+shift+z".into()))),
    rule("select all", Make::Just(|| Command::Keys("cmd+a".into()))),
    rule("save", Make::Just(|| Command::Keys("cmd+s".into()))),
    rule("dictation", Make::Just(|| Command::Dictation(true))),
    rule("start dictation", Make::Just(|| Command::Dictation(true))),
    rule("end dictation", Make::Just(|| Command::Dictation(false))),
    rule(
        "delete that sentence",
        Make::Just(|| Command::Fix(FixOp::DeleteSentence)),
    ),
    rule(
        "last word again",
        Make::Just(|| Command::Fix(FixOp::RetryWord)),
    ),
    rule(
        "volume up",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule("louder", Make::Just(|| Command::System(SystemOp::VolumeUp))),
    rule(
        "volume down",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "quieter",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule("sound off", Make::Just(|| Command::System(SystemOp::Mute))),
    rule(
        "brighter",
        Make::Just(|| Command::System(SystemOp::Brighter)),
    ),
    rule("dimmer", Make::Just(|| Command::System(SystemOp::Dimmer))),
    rule(
        "lock screen",
        Make::Just(|| Command::System(SystemOp::Lock)),
    ),
    rule(
        "take a screenshot",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    // #1259: other ways to say the system commands above.
    rule(
        "screenshot",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "take screenshot",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "screen capture",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "capture the screen",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "capture screen",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "turn up the volume",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "turn the volume up",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "turn down the volume",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "turn the volume down",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "brightness up",
        Make::Just(|| Command::System(SystemOp::Brighter)),
    ),
    rule(
        "turn up the brightness",
        Make::Just(|| Command::System(SystemOp::Brighter)),
    ),
    rule(
        "brightness down",
        Make::Just(|| Command::System(SystemOp::Dimmer)),
    ),
    rule(
        "turn down the brightness",
        Make::Just(|| Command::System(SystemOp::Dimmer)),
    ),
    rule(
        "lock the screen",
        Make::Just(|| Command::System(SystemOp::Lock)),
    ),
    rule(
        "lock my computer",
        Make::Just(|| Command::System(SystemOp::Lock)),
    ),
    rule(
        "dark mode",
        Make::Just(|| Command::System(SystemOp::DarkMode(true))),
    ),
    rule(
        "light mode",
        Make::Just(|| Command::System(SystemOp::DarkMode(false))),
    ),
    rule(
        "do not disturb on",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(true))),
    ),
    rule(
        "do not disturb off",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(false))),
    ),
    rule(
        "dark mode on",
        Make::Just(|| Command::System(SystemOp::DarkMode(true))),
    ),
    rule(
        "dark mode off",
        Make::Just(|| Command::System(SystemOp::DarkMode(false))),
    ),
    rule("restart", Make::Just(|| Command::System(SystemOp::Restart))),
    rule("log out", Make::Just(|| Command::System(SystemOp::LogOut))),
    rule("eris rest", Make::Just(|| Command::Listen(ListenOp::Rest))),
    rule(
        "go to sleep",
        Make::Just(|| Command::Listen(ListenOp::Rest)),
    ),
    rule("eris", Make::Just(|| Command::Listen(ListenOp::Wake))),
    rule(
        "what did you hear",
        Make::Just(|| Command::Listen(ListenOp::WhatHeard)),
    ),
    rule(
        "what can i say",
        Make::Just(|| Command::Listen(ListenOp::WhatCanISay)),
    ),
    rule(
        "new tab",
        Make::Just(|| Command::Verb("tab.new".into(), None)),
    ),
    rule(
        "close tab",
        Make::Just(|| Command::Verb("tab.close".into(), None)),
    ),
    rule(
        "next tab",
        Make::Just(|| Command::Verb("tab.next".into(), None)),
    ),
    rule(
        "previous tab",
        Make::Just(|| Command::Verb("tab.previous".into(), None)),
    ),
    rule("back", Make::Just(|| Command::Verb("back".into(), None))),
    rule("go back", Make::Just(|| Command::Verb("back".into(), None))),
    rule(
        "forward",
        Make::Just(|| Command::Verb("forward".into(), None)),
    ),
    rule(
        "go forward",
        Make::Just(|| Command::Verb("forward".into(), None)),
    ),
    rule(
        "reload",
        Make::Just(|| Command::Verb("reload".into(), None)),
    ),
    rule(
        "new message",
        Make::Just(|| Command::Verb("new".into(), None)),
    ),
    rule("reply", Make::Just(|| Command::Verb("reply".into(), None))),
    rule("send", Make::Just(|| Command::Verb("send".into(), None))),
    rule("mute", Make::Just(|| Command::Verb("mute".into(), None))),
    rule(
        "camera",
        Make::Just(|| Command::Verb("camera".into(), None)),
    ),
    rule(
        "leave meeting",
        Make::Just(|| Command::Verb("leave".into(), None)),
    ),
    rule("play", Make::Just(|| Command::Verb("play".into(), None))),
    rule("pause", Make::Just(|| Command::Verb("play".into(), None))),
    rule(
        "next track",
        Make::Just(|| Command::Verb("next".into(), None)),
    ),
    rule(
        "previous track",
        Make::Just(|| Command::Verb("previous".into(), None)),
    ),
    rule("number {}", Make::Number(Command::Pick)),
    rule("{}", Make::Number(Command::Pick)),
    rule("open {}", Make::Open(Opening::Opens)),
    rule("launch {}", Make::Open(Opening::Launches)),
    rule("start {}", Make::Open(Opening::Starts)),
    rule("quit {}", Make::App(|app| Command::QuitApp(Some(app)))),
    rule("switch to {}", Make::App(Command::SwitchApp)),
    rule(
        "no i meant {}",
        Make::Words(|said| Command::Meant(bare(said))),
    ),
    rule("i meant {}", Make::Words(|said| Command::Meant(bare(said)))),
    rule("press {}", Make::Words(|said| Command::Press(bare(said)))),
    rule("click {}", Make::Words(|said| Command::Press(bare(said)))),
    rule("type {}", Make::Words(Command::Type)),
    rule(
        "go to {}",
        Make::Words(|said| Command::Verb("go".into(), Some(bare(said)))),
    ),
    rule(
        "find {}",
        Make::Words(|said| Command::Verb("find".into(), Some(bare(said)))),
    ),
];
