//! messenger.* (ADR 0960): the person's chat with Eris in their messenger. The core keeps none of
//! it: the boot attaches the host that reads and writes the chat (desk-messenger) with
//! [`Core::set_messenger`], and the core answers the runtime alone from it. The host brings what the
//! person sent through [`Core::messenger_line`] and each change through [`Core::messenger_changed`].
//! A `film` is a turn's replay (ADR 0831): the core draws it as a video with addresses and amounts
//! hidden, hands the host the file for the paired chat alone, and deletes it once the call is over.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use desk_bridge::{
    BridgeError, BridgeEvent, ErrorCode, MessengerChangedData, MessengerChangedEvent,
    MessengerChoice, MessengerConnectParams, MessengerConnectResult, MessengerDisconnectParams,
    MessengerDisconnectResult, MessengerEditParams, MessengerEditResult, MessengerLineData,
    MessengerLineEvent, MessengerPairParams, MessengerPairResult, MessengerSendParams,
    MessengerSendResult, MessengerStatus, MessengerStatusParams, MessengerStatusResult,
    MessengerTypingParams, MessengerTypingResult,
};

use crate::handler::{Answer, Core, error, io_error, json};
use crate::sync::lock;

/// The caller the runtime calls as: the only one messenger.* answer.
const RUNTIME: &str = "desk";

/// Why the chat did not do what was asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MessengerRefusal {
    /// The messenger does not know the token.
    Token,
    /// Another program reads the same bot.
    Taken,
    /// The messenger was not reached, or refused for now.
    Offline,
    /// No bot is connected.
    NoBot,
    /// No chat is paired.
    NoChat,
    /// No keychain keeps the token.
    NoKeychain,
}

/// A replay drawn as a video: its file, which is gone once the send is over.
#[derive(Debug, Clone, PartialEq)]
pub struct MessengerVideo {
    pub path: PathBuf,
    pub seconds: f64,
}

/// What a message of hers shows above its words.
#[derive(Debug, Clone, PartialEq, Default)]
pub enum MessengerShown {
    #[default]
    Nothing,
    /// A PNG picture.
    Picture(Vec<u8>),
    Video(MessengerVideo),
}

/// A message of hers for the paired chat.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct MessengerMessage {
    pub text: String,
    pub shown: MessengerShown,
    pub choices: Vec<MessengerChoice>,
    pub quiet: bool,
}

/// What reads and writes the person's chat: its state, the bot, the pairing and her messages.
pub trait MessengerHost: Send + Sync {
    /// How the chat stands now.
    fn status(&self) -> MessengerStatus;
    /// Ask the messenger whose `token` it is, keep it and begin a pairing.
    fn connect(&self, token: &str) -> Result<MessengerStatus, MessengerRefusal>;
    /// Begin a pairing, replacing one that waits.
    fn pair(&self) -> Result<MessengerStatus, MessengerRefusal>;
    /// Forget the bot, its token and the paired chat.
    fn disconnect(&self) -> MessengerStatus;
    /// Send a message to the paired chat; its id.
    fn send(&self, message: &MessengerMessage) -> Result<u64, MessengerRefusal>;
    /// Change the message `id`: its words, or, without them, its buttons alone.
    fn edit(
        &self,
        id: u64,
        text: Option<&str>,
        choices: &[MessengerChoice],
    ) -> Result<(), MessengerRefusal>;
    /// Show that she writes.
    fn typing(&self) -> Result<(), MessengerRefusal>;
}

/// The host, once the boot attached it.
#[derive(Default)]
pub(crate) struct Seat {
    host: Mutex<Option<Arc<dyn MessengerHost>>>,
}

/// A file that is deleted when it goes out of scope.
struct Fleeting(PathBuf);

impl Drop for Fleeting {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

impl Core {
    /// Serve messenger.* from `host` (the boot's desk-messenger service).
    pub fn set_messenger(&self, host: Arc<dyn MessengerHost>) {
        *lock(&self.messenger.host) = Some(host);
    }

    /// Tell the runtime the chat changed; `paired` when the person's chat was paired just now.
    pub fn messenger_changed(&self, paired: bool) {
        self.events().publish_to(
            vec![RUNTIME.to_owned()],
            BridgeEvent::MessengerChanged(MessengerChangedEvent {
                event: Default::default(),
                data: MessengerChangedData {
                    paired: paired.then_some(true),
                },
            }),
        );
    }

    /// What the person sent in the paired chat, to the runtime.
    pub fn messenger_line(&self, line: MessengerLineData) {
        self.events().publish_to(
            vec![RUNTIME.to_owned()],
            BridgeEvent::MessengerLine(MessengerLineEvent {
                event: Default::default(),
                data: line,
            }),
        );
    }

    fn messenger_host(&self, caller: &str) -> Result<Arc<dyn MessengerHost>, BridgeError> {
        if caller != RUNTIME {
            let only = "only the desk itself uses the person's messenger chat".to_owned();
            return Err(error(ErrorCode::PermissionDenied, only));
        }
        let host = lock(&self.messenger.host).clone();
        host.ok_or_else(|| {
            let why = "this desk cannot reach a messenger".to_owned();
            error(ErrorCode::Unsupported, why)
        })
    }

    pub(crate) fn messenger_status(&self, caller: &str, _: MessengerStatusParams) -> Answer {
        let status = self.messenger_host(caller)?.status();
        json(MessengerStatusResult { status })
    }

    pub(crate) fn messenger_connect(&self, caller: &str, params: MessengerConnectParams) -> Answer {
        let host = self.messenger_host(caller)?;
        let status = host.connect(&params.token).map_err(refused)?;
        json(MessengerConnectResult { status })
    }

    pub(crate) fn messenger_pair(&self, caller: &str, _: MessengerPairParams) -> Answer {
        let status = self.messenger_host(caller)?.pair().map_err(refused)?;
        json(MessengerPairResult { status })
    }

    pub(crate) fn messenger_disconnect(
        &self,
        caller: &str,
        _: MessengerDisconnectParams,
    ) -> Answer {
        let status = self.messenger_host(caller)?.disconnect();
        json(MessengerDisconnectResult { status })
    }

    pub(crate) fn messenger_send(&self, caller: &str, params: MessengerSendParams) -> Answer {
        let host = self.messenger_host(caller)?;
        let mut film = None;
        let shown = match (params.picture, params.film) {
            (Some(picture), _) => MessengerShown::Picture(picture_bytes(&picture.image)?),
            (None, Some(of)) => {
                let video = self.messenger_film(&of.turn_id)?;
                film = Some(Fleeting(video.path.clone()));
                MessengerShown::Video(video)
            }
            (None, None) => MessengerShown::Nothing,
        };
        let message = MessengerMessage {
            text: params.text,
            shown,
            choices: params.choices.unwrap_or_default(),
            quiet: params.quiet.unwrap_or(false),
        };
        let sent = host.send(&message);
        drop(film);
        let message_id = sent.map_err(refused)?;
        json(MessengerSendResult { message_id })
    }

    pub(crate) fn messenger_edit(&self, caller: &str, params: MessengerEditParams) -> Answer {
        let host = self.messenger_host(caller)?;
        let choices = params.choices.unwrap_or_default();
        host.edit(params.message_id, params.text.as_deref(), &choices)
            .map_err(refused)?;
        json(MessengerEditResult {})
    }

    pub(crate) fn messenger_typing(&self, caller: &str, _: MessengerTypingParams) -> Answer {
        self.messenger_host(caller)?.typing().map_err(refused)?;
        json(MessengerTypingResult {})
    }

    /// The replay of `turn` as a video of its own in the temporary folder, addresses and amounts
    /// hidden: never in Movies, which is the person's own export.
    fn messenger_film(&self, turn: &str) -> Result<MessengerVideo, BridgeError> {
        let dir = std::env::temp_dir().join("endue-films");
        private_dir(&dir).map_err(io_error)?;
        let path = dir.join(format!("{}.mp4", crate::unguessable::id("film", 0)));
        let seconds = self.film_replay(turn, &path).inspect_err(|_| {
            let _ = fs::remove_file(&path);
        })?;
        Ok(MessengerVideo { path, seconds })
    }
}

/// Make `dir`, which only the person can open.
fn private_dir(dir: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

fn picture_bytes(image: &str) -> Result<Vec<u8>, BridgeError> {
    let bytes = base64::engine::general_purpose::STANDARD.decode(image).ok();
    let png = bytes.filter(|b| b.starts_with(b"\x89PNG\r\n\x1a\n"));
    png.ok_or_else(|| {
        error(
            ErrorCode::InvalidParams,
            "a picture is a PNG in base64".to_owned(),
        )
    })
}

fn refused(why: MessengerRefusal) -> BridgeError {
    use MessengerRefusal as R;
    let (code, said) = match why {
        R::Token => (
            ErrorCode::InvalidValue,
            "the messenger does not know this bot token",
        ),
        R::Taken => (
            ErrorCode::AlreadyExists,
            "another program reads this bot's messages",
        ),
        R::Offline => (ErrorCode::Offline, "the messenger was not reached"),
        R::NoBot => (ErrorCode::InvalidValue, "connect a bot first"),
        R::NoChat => (ErrorCode::InvalidValue, "no chat is paired"),
        R::NoKeychain => (
            ErrorCode::Unsupported,
            "this computer has no keychain to keep the bot's token in",
        ),
    };
    error(code, said.to_owned())
}
