//! The French rules. Every language's file says the same commands (a test compares them): a
//! new command is a row in each. Imperatives as said to an assistant (ouvre
//! Safari), and the Mac's own menu words for editing (copier, rétablir).

use super::{Make, Rule, bare};
use crate::{Amount, Command, Dir, FixOp, ListenOp, Opening, SystemOp, WindowOp};

const fn rule(pattern: &'static str, make: Make) -> Rule {
    Rule { pattern, make }
}

pub(super) const RULES: &[Rule] = &[
    rule("stop", Make::Just(|| Command::Stop)),
    rule("arrête", Make::Just(|| Command::Stop)),
    rule("arrête-toi", Make::Just(|| Command::Stop)),
    rule("arrête tout", Make::Just(|| Command::StopAll)),
    rule("stop tout", Make::Just(|| Command::StopAll)),
    rule("tout arrêter", Make::Just(|| Command::StopAll)),
    rule("arrêtez tout", Make::Just(|| Command::StopAll)),
    rule("reprends tout", Make::Just(|| Command::ResumeAll)),
    rule("reprends", Make::Just(|| Command::ResumeAll)),
    rule("tout reprendre", Make::Just(|| Command::ResumeAll)),
    rule("reprenez tout", Make::Just(|| Command::ResumeAll)),
    rule("continue", Make::Just(|| Command::GoOn)),
    rule("continuez", Make::Just(|| Command::GoOn)),
    rule("vas-y continue", Make::Just(|| Command::GoOn)),
    rule("répète", Make::Just(|| Command::SayAgain)),
    rule("répétez", Make::Just(|| Command::SayAgain)),
    rule("redis-le", Make::Just(|| Command::SayAgain)),
    rule("annule", Make::Just(|| Command::Cancel)),
    rule("annuler", Make::Just(|| Command::Cancel)),
    rule("laisse tomber", Make::Just(|| Command::Cancel)),
    rule("annule ça", Make::Just(|| Command::Undo)),
    rule("défais ça", Make::Just(|| Command::Undo)),
    rule("numéros", Make::Just(|| Command::ShowNumbers)),
    rule("affiche les numéros", Make::Just(|| Command::ShowNumbers)),
    rule("grille", Make::Just(|| Command::ShowGrid)),
    rule("affiche la grille", Make::Just(|| Command::ShowGrid)),
    rule(
        "descends",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Step)),
    ),
    rule(
        "défile vers le bas",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Step)),
    ),
    rule(
        "monte",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Step)),
    ),
    rule(
        "défile vers le haut",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Step)),
    ),
    rule(
        "tout en bas",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::End)),
    ),
    rule(
        "tout en haut",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::End)),
    ),
    rule(
        "continue de descendre",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Keep)),
    ),
    rule(
        "continue de monter",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Keep)),
    ),
    rule("encore", Make::Just(|| Command::More)),
    rule("encore une fois", Make::Just(|| Command::More)),
    rule(
        "moitié gauche",
        Make::Just(|| Command::Window(WindowOp::LeftHalf)),
    ),
    rule(
        "moitié droite",
        Make::Just(|| Command::Window(WindowOp::RightHalf)),
    ),
    rule(
        "plein écran",
        Make::Just(|| Command::Window(WindowOp::Full)),
    ),
    rule(
        "fenêtre suivante",
        Make::Just(|| Command::Window(WindowOp::Next)),
    ),
    rule(
        "fenêtre précédente",
        Make::Just(|| Command::Window(WindowOp::Previous)),
    ),
    rule(
        "ferme la fenêtre",
        Make::Just(|| Command::Window(WindowOp::Close)),
    ),
    rule(
        "réduis la fenêtre",
        Make::Just(|| Command::Window(WindowOp::Minimize)),
    ),
    rule("quitte cette app", Make::Just(|| Command::QuitApp(None))),
    rule(
        "quitte cette application",
        Make::Just(|| Command::QuitApp(None)),
    ),
    rule("copier", Make::Just(|| Command::Keys("cmd+c".into()))),
    rule("copie", Make::Just(|| Command::Keys("cmd+c".into()))),
    rule("coller", Make::Just(|| Command::Keys("cmd+v".into()))),
    rule("colle", Make::Just(|| Command::Keys("cmd+v".into()))),
    rule("couper", Make::Just(|| Command::Keys("cmd+x".into()))),
    rule("coupe", Make::Just(|| Command::Keys("cmd+x".into()))),
    rule(
        "annuler la frappe",
        Make::Just(|| Command::Keys("cmd+z".into())),
    ),
    rule(
        "rétablir",
        Make::Just(|| Command::Keys("cmd+shift+z".into())),
    ),
    rule(
        "tout sélectionner",
        Make::Just(|| Command::Keys("cmd+a".into())),
    ),
    rule("enregistrer", Make::Just(|| Command::Keys("cmd+s".into()))),
    rule("enregistre", Make::Just(|| Command::Keys("cmd+s".into()))),
    rule("dictée", Make::Just(|| Command::Dictation(true))),
    rule(
        "commence la dictée",
        Make::Just(|| Command::Dictation(true)),
    ),
    rule("fin de la dictée", Make::Just(|| Command::Dictation(false))),
    rule(
        "efface cette phrase",
        Make::Just(|| Command::Fix(FixOp::DeleteSentence)),
    ),
    rule(
        "corrige le dernier mot",
        Make::Just(|| Command::Fix(FixOp::RetryWord)),
    ),
    rule(
        "plus fort",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "monte le son",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "moins fort",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "baisse le son",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "coupe le son",
        Make::Just(|| Command::System(SystemOp::Mute)),
    ),
    rule(
        "plus lumineux",
        Make::Just(|| Command::System(SystemOp::Brighter)),
    ),
    rule(
        "moins lumineux",
        Make::Just(|| Command::System(SystemOp::Dimmer)),
    ),
    rule(
        "verrouille l'écran",
        Make::Just(|| Command::System(SystemOp::Lock)),
    ),
    rule(
        "capture d'écran",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    // #1259: other ways to say the system commands above.
    rule(
        "capture écran",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "fais une capture d'écran",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "faire une capture d'écran",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "copie d'écran",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "augmente le volume",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "baisse le volume",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "augmente la luminosité",
        Make::Just(|| Command::System(SystemOp::Brighter)),
    ),
    rule(
        "baisse la luminosité",
        Make::Just(|| Command::System(SystemOp::Dimmer)),
    ),
    rule(
        "verrouiller l'écran",
        Make::Just(|| Command::System(SystemOp::Lock)),
    ),
    rule(
        "mode sombre",
        Make::Just(|| Command::System(SystemOp::DarkMode(true))),
    ),
    rule(
        "mode clair",
        Make::Just(|| Command::System(SystemOp::DarkMode(false))),
    ),
    rule(
        "active ne pas déranger",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(true))),
    ),
    rule(
        "désactive ne pas déranger",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(false))),
    ),
    rule(
        "active le mode sombre",
        Make::Just(|| Command::System(SystemOp::DarkMode(true))),
    ),
    rule(
        "désactive le mode sombre",
        Make::Just(|| Command::System(SystemOp::DarkMode(false))),
    ),
    rule(
        "redémarre",
        Make::Just(|| Command::System(SystemOp::Restart)),
    ),
    rule(
        "déconnexion",
        Make::Just(|| Command::System(SystemOp::LogOut)),
    ),
    rule(
        "déconnecte-toi",
        Make::Just(|| Command::System(SystemOp::LogOut)),
    ),
    rule(
        "eris repose-toi",
        Make::Just(|| Command::Listen(ListenOp::Rest)),
    ),
    rule("repose-toi", Make::Just(|| Command::Listen(ListenOp::Rest))),
    rule("eris", Make::Just(|| Command::Listen(ListenOp::Wake))),
    rule("éris", Make::Just(|| Command::Listen(ListenOp::Wake))),
    rule(
        "qu'as-tu entendu",
        Make::Just(|| Command::Listen(ListenOp::WhatHeard)),
    ),
    rule(
        "que puis-je dire",
        Make::Just(|| Command::Listen(ListenOp::WhatCanISay)),
    ),
    rule(
        "nouvel onglet",
        Make::Just(|| Command::Verb("tab.new".into(), None)),
    ),
    rule(
        "ferme l'onglet",
        Make::Just(|| Command::Verb("tab.close".into(), None)),
    ),
    rule(
        "onglet suivant",
        Make::Just(|| Command::Verb("tab.next".into(), None)),
    ),
    rule(
        "onglet précédent",
        Make::Just(|| Command::Verb("tab.previous".into(), None)),
    ),
    rule("retour", Make::Just(|| Command::Verb("back".into(), None))),
    rule("reviens", Make::Just(|| Command::Verb("back".into(), None))),
    rule(
        "avance",
        Make::Just(|| Command::Verb("forward".into(), None)),
    ),
    rule(
        "actualise",
        Make::Just(|| Command::Verb("reload".into(), None)),
    ),
    rule(
        "recharge",
        Make::Just(|| Command::Verb("reload".into(), None)),
    ),
    rule(
        "nouveau message",
        Make::Just(|| Command::Verb("new".into(), None)),
    ),
    rule(
        "réponds",
        Make::Just(|| Command::Verb("reply".into(), None)),
    ),
    rule("envoie", Make::Just(|| Command::Verb("send".into(), None))),
    rule(
        "coupe le micro",
        Make::Just(|| Command::Verb("mute".into(), None)),
    ),
    rule(
        "caméra",
        Make::Just(|| Command::Verb("camera".into(), None)),
    ),
    rule(
        "quitte la réunion",
        Make::Just(|| Command::Verb("leave".into(), None)),
    ),
    rule("lecture", Make::Just(|| Command::Verb("play".into(), None))),
    rule("pause", Make::Just(|| Command::Verb("play".into(), None))),
    rule(
        "morceau suivant",
        Make::Just(|| Command::Verb("next".into(), None)),
    ),
    rule(
        "morceau précédent",
        Make::Just(|| Command::Verb("previous".into(), None)),
    ),
    rule("numéro {}", Make::Number(Command::Pick)),
    rule("{}", Make::Number(Command::Pick)),
    rule("ouvre {}", Make::Open(Opening::Opens)),
    rule("lance {}", Make::Open(Opening::Starts)),
    rule("ouvrir {}", Make::Open(Opening::Opens)),
    rule("ouvrez {}", Make::Open(Opening::Opens)),
    rule("lancez {}", Make::Open(Opening::Starts)),
    rule("démarre {}", Make::Open(Opening::Starts)),
    rule("quitte {}", Make::App(|app| Command::QuitApp(Some(app)))),
    rule("quitter {}", Make::App(|app| Command::QuitApp(Some(app)))),
    rule("passe à {}", Make::App(Command::SwitchApp)),
    rule("bascule sur {}", Make::App(Command::SwitchApp)),
    rule(
        "je voulais dire {}",
        Make::Words(|said| Command::Meant(bare(said))),
    ),
    rule(
        "appuie sur {}",
        Make::Words(|said| Command::Press(bare(said))),
    ),
    rule(
        "clique sur {}",
        Make::Words(|said| Command::Press(bare(said))),
    ),
    rule("écris {}", Make::Words(Command::Type)),
    rule("tape {}", Make::Words(Command::Type)),
    rule(
        "va sur {}",
        Make::Words(|said| Command::Verb("go".into(), Some(bare(said)))),
    ),
    rule(
        "va à {}",
        Make::Words(|said| Command::Verb("go".into(), Some(bare(said)))),
    ),
    rule(
        "recherche {}",
        Make::Words(|said| Command::Verb("find".into(), Some(bare(said)))),
    ),
    rule(
        "cherche {}",
        Make::Words(|said| Command::Verb("find".into(), Some(bare(said)))),
    ),
];
