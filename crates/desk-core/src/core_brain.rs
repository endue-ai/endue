//! The brain side of `Core`: brain.say, and opening a session on this desk. A desk has one brain
//! (`with_brain`) or chooses among several (`with_brains`, brain_choice.rs, ADR 0094).

use std::sync::Arc;

use desk_brain::Brain;
use desk_bridge::{BrainSayParams, BrainSayResult, BridgeEvent, ErrorCode, Permission};
use desk_spoken::{Lang, language_of};

use crate::conversation::{BrainOptions, Conversation, Said};
use crate::handler::{Answer, Core, error, json};
use crate::language::Language;
use crate::lease::LeaseError;
use crate::perm::Target;

impl Core {
    /// The desktop host supplies the OS language at startup. Explicit desk settings override it.
    pub fn set_system_language(&self, language: Language) {
        let _ = self.system_language.set(language);
    }

    /// The language Eris writes in unless the person asks for another: the desk's.
    pub(crate) fn eris_language(&self) -> Option<Language> {
        let chosen = self.setting_in_force("desk", "language");
        (chosen.as_ref().and_then(|v| v.as_str()))
            .and_then(Language::of)
            .or_else(|| self.system_language.get().copied())
    }

    /// The desk's language, as the grammar of short lines names it.
    pub(crate) fn spoken_language(&self) -> Lang {
        let desk = self.eris_language().map(Language::code);
        desk.and_then(Lang::from_code).unwrap_or(Lang::En)
    }

    /// The code of the language `line` is in (ADR 0983): `und`, which nothing is scored in, where
    /// it is none of the desk's.
    pub(crate) fn line_language(&self, line: &str) -> &'static str {
        language_of(line, self.spoken_language()).map_or("und", Lang::code)
    }

    /// Answer brain.say with `brain`. The session store lives in `options.state_file`.
    pub fn with_brain(mut self, brain: Arc<dyn Brain>, options: BrainOptions) -> Self {
        if let Some(path) = &options.state_file {
            self.screen_state(path, crate::sessions::readable);
        }
        self.conversation = Some(Conversation::new(brain, self.events().clone(), options));
        self
    }

    /// Continue `session_id` on this desk, taking its lease over from any other desk. The desk that
    /// held it becomes read-only.
    pub fn open_session(&self, session_id: &str) -> Result<(), LeaseError> {
        self.talking()
            .ok_or(LeaseError::NoSession)?
            .conversation
            .open(session_id)
    }

    /// The brain session this desk continues, once it has one.
    pub fn brain_session(&self) -> Option<String> {
        self.talking()?.conversation.session_id()
    }

    pub(crate) fn brain_say(&self, caller: &str, params: BrainSayParams) -> Answer {
        self.check(
            caller,
            &Permission::BrainConverse(params.scope),
            &Target::None,
        )?;
        let picked = self.talking().ok_or_else(|| {
            error(
                ErrorCode::Unsupported,
                "no brain is configured for this desk".to_owned(),
            )
        })?;
        let text = params.text.trim();
        if text.is_empty() {
            return Err(error(
                ErrorCode::InvalidParams,
                "brain.say needs some text".to_owned(),
            ));
        }
        let person = caller == "desk" || self.trusted_builtin(caller, "endue.eris");
        if person && let Ok(control) = self.computer.control() {
            control.asked();
        }
        // The conversation keeps the line as said; a resumed one whose session is gone tells the
        // new session its summary first (ADR 0506).
        let primer = crate::conversations_turn::lock(&self.conversations)
            .primer
            .take();
        let sent = match &primer {
            Some(primer) => format!("{primer}\n\n{text}"),
            None => text.to_owned(),
        };
        let given = params.attachments.unwrap_or_default();
        let read = self.read_attachments(&given, person)?;
        let reads = self.grant_turn_reads(&read.paths);
        let names: Vec<String> = read.items.iter().map(|a| a.name().to_owned()).collect();
        // A turn that comes while another holds the session runs beside it, and reads first what
        // was said before it (ADR 0727); so may one handed to the next brain while another of the
        // person's requests runs there (ADR 0794).
        let running = !self.turn_stops.going().is_empty();
        let beside = (picked.conversation.busy() || running).then(|| {
            let store = crate::conversations_turn::lock(&self.conversations);
            store.current().and_then(|id| store.beside(id))
        });
        // A line follows one of its caller's turns that goes on (ADR 0779); one that does not
        // hears the person's requests still going, so the brain can follow one.
        let after = (params.after)
            .filter(|turn| self.turn_stops.caller_of(turn).as_deref() == Some(caller));
        // Only a desk whose tools run its turns can follow one, and hears when they end.
        let routed = self.me.get().is_some();
        let going = (person && routed && after.is_none())
            .then(|| going_note(&self.turn_stops.going()))
            .flatten();
        let said = Said {
            desk: params.desk,
            attached: read.items,
            person,
            own: person.then(|| params.text.clone()),
            language: if person { self.eris_language() } else { None },
            primer: beside.flatten(),
            going,
            after,
            // Only the person's own surfaces say a line was spoken (ADR 0881).
            spoken: person && params.spoken == Some(true),
            conversation: person.then(|| {
                let mut store = crate::conversations_turn::lock(&self.conversations);
                store.current_or_new(crate::conversations_turn::now())
            }),
        };
        let heard = self
            .events()
            .subscribe_to(|e| matches!(e, BridgeEvent::BrainTurn(_)));
        let recorder = crate::conversations_turn::Recorder {
            store: self.conversations_store(),
            index: self.index.clone(),
            conversation: Arc::clone(&picked.conversation),
            brain: picked.chosen,
            keep_days: self.conversations_keep_days(),
        };
        // The person's own line, unprimed and with nothing handed, may skip the brain (ADR 0472).
        if person && primer.is_none() && said.attached.is_empty() {
            self.quick.offer(&sent, said.desk.clone());
        }
        // What goes with the turn first: it may be over before `say` returns.
        let turn_id = picked.conversation.next_turn();
        self.keep_turn_reads(&turn_id, reads);
        self.cite_attached(&turn_id, &read.paths);
        self.turn_stops
            .said(&turn_id, caller, person.then_some(text));
        picked
            .conversation
            .say(&turn_id, &sent, said, picked.fallback);
        recorder.said(&turn_id, text, names, heard);
        json(BrainSayResult { turn_id })
    }
}

/// The most going requests a line hears of, and the most of each one's words.
const GOING_MOST: usize = 6;
const GOING_WORDS: usize = 120;

/// What a line hears of the person's requests still going (ADR 0779): each by its turn, and when
/// to follow one with `desk.eris.after`. None while nothing else goes on.
fn going_note(going: &[(String, String)]) -> Option<String> {
    if going.is_empty() {
        return None;
    }
    let listed: Vec<String> = going
        .iter()
        .rev()
        .take(GOING_MOST)
        .rev()
        .map(|(turn, line)| {
            let words: String = line.split_whitespace().collect::<Vec<_>>().join(" ");
            let cut: String = words.chars().take(GOING_WORDS).collect();
            format!("{turn} \"{cut}\"")
        })
        .collect();
    Some(format!(
        "(Requests of the person's still running, by turn: {}. If this line needs one of them to \
         end first, because it uses what that request finds or does or works on the same windows \
         or files, call desk.eris.after with that turn before anything else; otherwise do not \
         wait for them.)",
        listed.join("; ")
    ))
}
