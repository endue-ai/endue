//! The German rules. Every language's file says the same commands (a test compares them): a
//! new command is a row in each. Imperatives and infinitives, as said to an
//! assistant: öffne Safari, Safari öffnen. A literal that another starts with comes after it:
//! drücke before drück.

use super::{Make, Rule, bare};
use crate::{Amount, Command, Dir, FixOp, ListenOp, SystemOp, WindowOp};

const fn rule(pattern: &'static str, make: Make) -> Rule {
    Rule { pattern, make }
}

pub(super) const RULES: &[Rule] = &[
    rule("stopp", Make::Just(|| Command::Stop)),
    rule("stop", Make::Just(|| Command::Stop)),
    rule("halt", Make::Just(|| Command::Stop)),
    rule("alles stoppen", Make::Just(|| Command::StopAll)),
    rule("stopp alles", Make::Just(|| Command::StopAll)),
    rule("alles anhalten", Make::Just(|| Command::StopAll)),
    rule("halt alles an", Make::Just(|| Command::StopAll)),
    rule("alles fortsetzen", Make::Just(|| Command::ResumeAll)),
    rule("fortsetzen", Make::Just(|| Command::ResumeAll)),
    rule("weitermachen", Make::Just(|| Command::ResumeAll)),
    rule("mach weiter", Make::Just(|| Command::GoOn)),
    rule("weiter", Make::Just(|| Command::GoOn)),
    rule("red weiter", Make::Just(|| Command::GoOn)),
    rule("sag das noch mal", Make::Just(|| Command::SayAgain)),
    rule("sag es noch mal", Make::Just(|| Command::SayAgain)),
    rule("wiederhole das", Make::Just(|| Command::SayAgain)),
    rule("abbrechen", Make::Just(|| Command::Cancel)),
    rule("nimm das zurück", Make::Just(|| Command::Undo)),
    rule("mach das rückgängig", Make::Just(|| Command::Undo)),
    rule("nummern", Make::Just(|| Command::ShowNumbers)),
    rule("nummern zeigen", Make::Just(|| Command::ShowNumbers)),
    rule("raster", Make::Just(|| Command::ShowGrid)),
    rule("raster zeigen", Make::Just(|| Command::ShowGrid)),
    rule(
        "runter",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Step)),
    ),
    rule(
        "nach unten scrollen",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Step)),
    ),
    rule(
        "hoch",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Step)),
    ),
    rule(
        "nach oben scrollen",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Step)),
    ),
    rule(
        "ganz nach unten",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::End)),
    ),
    rule(
        "ganz nach oben",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::End)),
    ),
    rule(
        "weiter runter",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Keep)),
    ),
    rule(
        "weiter hoch",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Keep)),
    ),
    rule("mehr", Make::Just(|| Command::More)),
    rule("noch mal", Make::Just(|| Command::More)),
    rule(
        "linke hälfte",
        Make::Just(|| Command::Window(WindowOp::LeftHalf)),
    ),
    rule(
        "rechte hälfte",
        Make::Just(|| Command::Window(WindowOp::RightHalf)),
    ),
    rule("vollbild", Make::Just(|| Command::Window(WindowOp::Full))),
    rule(
        "nächstes fenster",
        Make::Just(|| Command::Window(WindowOp::Next)),
    ),
    rule(
        "vorheriges fenster",
        Make::Just(|| Command::Window(WindowOp::Previous)),
    ),
    rule(
        "fenster schließen",
        Make::Just(|| Command::Window(WindowOp::Close)),
    ),
    rule("schließen", Make::Just(|| Command::Window(WindowOp::Close))),
    rule(
        "minimieren",
        Make::Just(|| Command::Window(WindowOp::Minimize)),
    ),
    rule("diese app beenden", Make::Just(|| Command::QuitApp(None))),
    rule("kopieren", Make::Just(|| Command::Keys("cmd+c".into()))),
    rule("einsetzen", Make::Just(|| Command::Keys("cmd+v".into()))),
    rule("einfügen", Make::Just(|| Command::Keys("cmd+v".into()))),
    rule("ausschneiden", Make::Just(|| Command::Keys("cmd+x".into()))),
    rule("widerrufen", Make::Just(|| Command::Keys("cmd+z".into()))),
    rule(
        "wiederholen",
        Make::Just(|| Command::Keys("cmd+shift+z".into())),
    ),
    rule(
        "alles auswählen",
        Make::Just(|| Command::Keys("cmd+a".into())),
    ),
    rule("sichern", Make::Just(|| Command::Keys("cmd+s".into()))),
    rule("speichern", Make::Just(|| Command::Keys("cmd+s".into()))),
    rule("diktat", Make::Just(|| Command::Dictation(true))),
    rule("diktat starten", Make::Just(|| Command::Dictation(true))),
    rule("diktat beenden", Make::Just(|| Command::Dictation(false))),
    rule(
        "den satz löschen",
        Make::Just(|| Command::Fix(FixOp::DeleteSentence)),
    ),
    rule(
        "letztes wort noch mal",
        Make::Just(|| Command::Fix(FixOp::RetryWord)),
    ),
    rule("lauter", Make::Just(|| Command::System(SystemOp::VolumeUp))),
    rule(
        "leiser",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule("ton aus", Make::Just(|| Command::System(SystemOp::Mute))),
    rule("heller", Make::Just(|| Command::System(SystemOp::Brighter))),
    rule("dunkler", Make::Just(|| Command::System(SystemOp::Dimmer))),
    rule(
        "bildschirm sperren",
        Make::Just(|| Command::System(SystemOp::Lock)),
    ),
    rule(
        "bildschirmfoto",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    // #1259: other ways to say the system commands above.
    rule(
        "screenshot",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "mach einen screenshot",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "einen screenshot machen",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "bildschirmfoto machen",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "mach lauter",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "lauter machen",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "mach leiser",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "leiser machen",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "helligkeit hoch",
        Make::Just(|| Command::System(SystemOp::Brighter)),
    ),
    rule(
        "helligkeit runter",
        Make::Just(|| Command::System(SystemOp::Dimmer)),
    ),
    rule(
        "sperr den bildschirm",
        Make::Just(|| Command::System(SystemOp::Lock)),
    ),
    rule(
        "dunkelmodus",
        Make::Just(|| Command::System(SystemOp::DarkMode(true))),
    ),
    rule(
        "hellmodus",
        Make::Just(|| Command::System(SystemOp::DarkMode(false))),
    ),
    rule(
        "nicht stören an",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(true))),
    ),
    rule(
        "nicht stören aus",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(false))),
    ),
    rule(
        "dunkelmodus an",
        Make::Just(|| Command::System(SystemOp::DarkMode(true))),
    ),
    rule(
        "dunkelmodus aus",
        Make::Just(|| Command::System(SystemOp::DarkMode(false))),
    ),
    rule(
        "neu starten",
        Make::Just(|| Command::System(SystemOp::Restart)),
    ),
    rule("abmelden", Make::Just(|| Command::System(SystemOp::LogOut))),
    rule(
        "eris ruh dich aus",
        Make::Just(|| Command::Listen(ListenOp::Rest)),
    ),
    rule(
        "ruh dich aus",
        Make::Just(|| Command::Listen(ListenOp::Rest)),
    ),
    rule("eris", Make::Just(|| Command::Listen(ListenOp::Wake))),
    rule(
        "was hast du gehört",
        Make::Just(|| Command::Listen(ListenOp::WhatHeard)),
    ),
    rule(
        "was kann ich sagen",
        Make::Just(|| Command::Listen(ListenOp::WhatCanISay)),
    ),
    rule(
        "neuer tab",
        Make::Just(|| Command::Verb("tab.new".into(), None)),
    ),
    rule(
        "tab schließen",
        Make::Just(|| Command::Verb("tab.close".into(), None)),
    ),
    rule(
        "nächster tab",
        Make::Just(|| Command::Verb("tab.next".into(), None)),
    ),
    rule(
        "vorheriger tab",
        Make::Just(|| Command::Verb("tab.previous".into(), None)),
    ),
    rule("zurück", Make::Just(|| Command::Verb("back".into(), None))),
    rule(
        "vorwärts",
        Make::Just(|| Command::Verb("forward".into(), None)),
    ),
    rule(
        "neu laden",
        Make::Just(|| Command::Verb("reload".into(), None)),
    ),
    rule(
        "neue nachricht",
        Make::Just(|| Command::Verb("new".into(), None)),
    ),
    rule(
        "antworten",
        Make::Just(|| Command::Verb("reply".into(), None)),
    ),
    rule("senden", Make::Just(|| Command::Verb("send".into(), None))),
    rule(
        "stummschalten",
        Make::Just(|| Command::Verb("mute".into(), None)),
    ),
    rule(
        "kamera",
        Make::Just(|| Command::Verb("camera".into(), None)),
    ),
    rule(
        "meeting verlassen",
        Make::Just(|| Command::Verb("leave".into(), None)),
    ),
    rule(
        "abspielen",
        Make::Just(|| Command::Verb("play".into(), None)),
    ),
    rule("pause", Make::Just(|| Command::Verb("play".into(), None))),
    rule(
        "nächster titel",
        Make::Just(|| Command::Verb("next".into(), None)),
    ),
    rule(
        "vorheriger titel",
        Make::Just(|| Command::Verb("previous".into(), None)),
    ),
    rule("nummer {}", Make::Number(Command::Pick)),
    rule("{}", Make::Number(Command::Pick)),
    rule("öffne {}", Make::App(Command::OpenApp, false)),
    rule("{} öffnen", Make::App(Command::OpenApp, false)),
    rule("starte {}", Make::App(Command::OpenApp, false)),
    rule("{} starten", Make::App(Command::OpenApp, false)),
    rule(
        "beende {}",
        Make::App(|app| Command::QuitApp(Some(app)), true),
    ),
    rule(
        "{} beenden",
        Make::App(|app| Command::QuitApp(Some(app)), true),
    ),
    rule("wechsle zu {}", Make::App(Command::SwitchApp, true)),
    rule("zu {} wechseln", Make::App(Command::SwitchApp, true)),
    rule(
        "ich meinte {}",
        Make::Words(|said| Command::Meant(bare(said))),
    ),
    rule("drücke {}", Make::Words(|said| Command::Press(bare(said)))),
    rule("drück {}", Make::Words(|said| Command::Press(bare(said)))),
    rule(
        "klicke auf {}",
        Make::Words(|said| Command::Press(bare(said))),
    ),
    rule(
        "klick auf {}",
        Make::Words(|said| Command::Press(bare(said))),
    ),
    rule("schreibe {}", Make::Words(Command::Type)),
    rule("schreib {}", Make::Words(Command::Type)),
    rule("tippe {}", Make::Words(Command::Type)),
    rule(
        "gehe zu {}",
        Make::Words(|said| Command::Verb("go".into(), Some(bare(said)))),
    ),
    rule(
        "geh zu {}",
        Make::Words(|said| Command::Verb("go".into(), Some(bare(said)))),
    ),
    rule(
        "suche nach {}",
        Make::Words(|said| Command::Verb("find".into(), Some(bare(said)))),
    ),
    rule(
        "suche {}",
        Make::Words(|said| Command::Verb("find".into(), Some(bare(said)))),
    ),
];
