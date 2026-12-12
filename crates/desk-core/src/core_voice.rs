//! voice.* (ADR 0444): hands-free use. The runtime hands each heard line to `voice.hear`, and a
//! desk-handsfree session acts on the computer: a spoken command is the person's own act, as a
//! key they press is, so it takes no approval card; what matters waits for their spoken answer
//! inside the session. Only the runtime may call, which does while the person has hands-free use
//! on. "Stop" also raises the desk's stop flag, so agents stop too; the person's next line for
//! Eris lowers it again, since a person without hands cannot press Resume. "Stop" and "rest" end
//! the conversation (`ends`), so the runtime opens no follow-up window (#1260). "Undo" goes to Eris
//! when her act is newer than the person's last hands-free command (ADR 0655): she takes back her
//! request; otherwise the session presses Mod+Z in the front app as before.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use desk_bridge::{
    AudioLang, BridgeError, BridgeEvent, ErrorCode, VoiceHearParams, VoiceHearResult, VoiceHeard,
    VoiceListData, VoiceListEvent, VoiceMark, VoiceMode, VoiceModeParams, VoiceModeResult,
    VoiceNumbersData, VoiceNumbersEvent, VoiceTag,
};
use desk_computer::{Action, Control, Verdict};
use desk_handsfree::{Everything, Heard, Screen, Session, Tag};
use desk_spoken::{Command, Context, Lang, Mark, Mode, Outcome, Parsed, Shown, parse, shown};

use crate::events::EventBus;
use crate::handler::{Answer, Core, error, json};
use crate::spoken_words::Listed;

const RUNTIME: &str = "desk";

/// The sessions, one per language heard. System acts go through the core's system (ADR 0465).
#[derive(Default)]
pub(crate) struct Voice {
    sessions: Mutex<HashMap<Lang, Arc<Session>>>,
    /// The endue agents' names the desk last listed, for the person's words (ADR 0696).
    listed: Listed,
}

/// Draws by telling the runtime: numbers and lists are its to show.
struct Events(EventBus);

impl Screen for Events {
    // The line goes back as voice.hear's answer.
    fn show(&self, _: &Shown) {}

    fn numbers(&self, tags: &[Tag]) {
        let tags = tags
            .iter()
            .map(|tag| VoiceTag {
                number: u64::from(tag.number),
                x: tag.frame.x,
                y: tag.frame.y,
                width: tag.frame.width,
                height: tag.frame.height,
            })
            .collect();
        let event = VoiceNumbersEvent {
            event: Default::default(),
            data: VoiceNumbersData { tags },
        };
        self.0
            .publish_to(vec![RUNTIME.to_owned()], BridgeEvent::VoiceNumbers(event));
    }

    fn list(&self, items: &[String]) {
        let items = items.iter().take(200).cloned().collect();
        let event = VoiceListEvent {
            event: Default::default(),
            data: VoiceListData { items },
        };
        self.0
            .publish_to(vec![RUNTIME.to_owned()], BridgeEvent::VoiceList(event));
    }
}

/// The grammar's language for the bridge's: the desk's six, by the same codes (ADR 0493). The
/// recogniser hears a capture in its code too (`core_audio`).
pub(crate) fn lang(lang: AudioLang) -> Lang {
    match lang {
        AudioLang::Ko => Lang::Ko,
        AudioLang::En => Lang::En,
        AudioLang::Ja => Lang::Ja,
        AudioLang::Zh => Lang::Zh,
        AudioLang::Fr => Lang::Fr,
        AudioLang::De => Lang::De,
    }
}

fn mode_out(mode: Mode) -> VoiceMode {
    match mode {
        Mode::Command => VoiceMode::Command,
        Mode::Dictation => VoiceMode::Dictation,
        Mode::Resting => VoiceMode::Resting,
        Mode::Named => VoiceMode::Named,
    }
}

fn mode_in(mode: VoiceMode) -> Mode {
    match mode {
        VoiceMode::Command => Mode::Command,
        VoiceMode::Dictation => Mode::Dictation,
        VoiceMode::Resting => Mode::Resting,
        VoiceMode::Named => Mode::Named,
    }
}

fn mark(mark: Mark) -> VoiceMark {
    match mark {
        Mark::Done => VoiceMark::Done,
        Mark::Working => VoiceMark::Working,
        Mark::Asking => VoiceMark::Asking,
        Mark::Problem => VoiceMark::Problem,
    }
}

impl Core {
    /// The endue agents' names the desk last listed.
    pub(crate) fn voice_listed(&self) -> &Listed {
        &self.voice.listed
    }

    fn voice_session(&self, caller: &str, lang: Lang) -> Result<Arc<Session>, BridgeError> {
        if caller != RUNTIME {
            let only = "only the desk itself hands heard lines to hands-free use";
            return Err(error(ErrorCode::PermissionDenied, only.to_owned()));
        }
        let mut sessions = self
            .voice
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if let Some(session) = sessions.get(&lang) {
            return Ok(Arc::clone(session));
        }
        // The session's own control and stop flag: a spoken command is the person's act, so its
        // guard allows it, and the person's next line may run after their own "stop".
        let computer = self.computer.computer()?;
        let control = Arc::new(Control::new(computer, |_: &Action| Verdict::Allow));
        let connectors = self.verb_connectors()?;
        let lessons = self.path_lessons();
        let system = self.system();
        let screen = Arc::new(Events(self.events().clone()));
        let session = Arc::new(Session::new(
            lang, control, connectors, lessons, system, screen,
        ));
        sessions.insert(lang, Arc::clone(&session));
        Ok(session)
    }

    pub(crate) fn voice_hear(&self, caller: &str, params: VoiceHearParams) -> Answer {
        let session = self.voice_session(caller, lang(params.lang))?;
        // A whole line is read with the person's own words, as they are now (ADR 0696): what a
        // pick or "그건 X라고 해" taught is put right first, and names near a word are asked about.
        if params.r#final {
            let words = self.person_words();
            session.set_words(words.names, words.phrases);
        }
        // The person's words for a shortcut they chose mean it, before the grammar (ADR 0640), and
        // so does a phrase of theirs they let win (ADR 0622): the line goes to Eris, whose turn runs
        // it as the person's own.
        let theirs = |text: &str| self.names_shortcut(text) || self.names_protocol(text);
        if params.r#final && theirs(&session.corrected(&params.text)) {
            self.resume_computer();
            return json(VoiceHearResult {
                heard: VoiceHeard::Eris,
                line: None,
                mark: None,
                text: Some(params.text),
                mode: mode_out(session.mode()),
                ends: None,
                say: None,
            });
        }
        // "되돌려" right after her act takes her request back: the runtime asks brain.undo.
        let spoken = lang(params.lang);
        let parsed = parse(&params.text, spoken, &Context::default());
        let undo = matches!(parsed, Parsed::Command(Command::Undo));
        if params.r#final && undo && session.mode() == Mode::Command && self.acts.hers_last() {
            let line = shown(params.text.trim(), &Outcome::WithEris, spoken);
            return json(VoiceHearResult {
                heard: VoiceHeard::Eris,
                line: Some(line.line),
                mark: Some(mark(line.mark)),
                text: Some(params.text),
                mode: mode_out(session.mode()),
                ends: None,
                say: None,
            });
        }
        // "계속해" resumes a halt, and otherwise goes on with her answer (JV-02c).
        session.set_halted(self.halted());
        let heard = session.hear(&params.text, params.r#final);
        if matches!(heard, Heard::Shown(_)) {
            self.acts.person_acted();
        }
        let stopped = session.took_stop();
        if stopped {
            self.stop_computer();
        }
        // "Stop everything" halts all that acts for the person, with no brain needed (JV-10).
        match session.took_everything() {
            Some(Everything::Stop) => drop(self.halt()),
            Some(Everything::Resume) => drop(self.resume_all()),
            None => {}
        }
        let mode = session.mode();
        // Stop, or rest: the conversation is over and no follow-up window opens (#1260).
        let ends = stopped || (mode == Mode::Resting && !matches!(heard, Heard::Quiet));
        let shown = |shown: Shown| (Some(shown.line), Some(mark(shown.mark)));
        let mut say = None;
        let (heard, (line, mark), text) = match heard {
            Heard::Quiet => (VoiceHeard::Quiet, (None, None), None),
            Heard::Shown(line) => (VoiceHeard::Shown, shown(line), None),
            // A question back is said aloud too, and the answer heard (ADR 0696).
            Heard::Ask(line) => {
                say = Some(line.line.clone());
                (VoiceHeard::Shown, shown(line), None)
            }
            Heard::Eris { text, shown: line } => {
                // The person asks Eris for something: she may use the computer again.
                self.resume_computer();
                (VoiceHeard::Eris, shown(line), Some(text))
            }
        };
        json(VoiceHearResult {
            heard,
            line,
            mark,
            text,
            mode: mode_out(mode),
            ends: ends.then_some(true),
            say,
        })
    }

    /// Everything halted another way: each session stops what it does and drops what waits.
    pub(crate) fn voice_stop_now(&self) {
        let sessions = self.voice.sessions.lock();
        let sessions = sessions.unwrap_or_else(|e| e.into_inner());
        for session in sessions.values() {
            session.stop_now();
        }
    }

    pub(crate) fn voice_mode(&self, caller: &str, params: VoiceModeParams) -> Answer {
        let session = self.voice_session(caller, lang(params.lang))?;
        if let Some(mode) = params.mode {
            session.set_mode(mode_in(mode));
        }
        json(VoiceModeResult {
            mode: mode_out(session.mode()),
        })
    }
}
