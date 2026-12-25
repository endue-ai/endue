//! The chat's host (ADR 0960): what the core answers messenger.* from. It keeps the bot's token in
//! the OS keychain, starts and ends the reading, begins pairings and sends her messages.

use std::path::PathBuf;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime};

use desk_bridge::{
    MessengerBot, MessengerChoice, MessengerPerson, MessengerProblem, MessengerService,
    MessengerState, MessengerStatus,
};
use desk_core::account::Keychain;
use desk_core::{MessengerHost, MessengerMessage, MessengerRefusal as Refusal, MessengerShown};
use serde_json::{Map, Value, json};

use crate::api::{Api, Fault, TELEGRAM};
use crate::desk::Desk;
use crate::poll::{self, HOLD};
use crate::shared::{Pending, Shared, lock};
use crate::store::{Bot, Kept, Store};
use crate::words::{html, length};

/// The keychain account of the bot's token.
const TOKEN: &str = "messenger/telegram";
/// The longest words under a picture or a video; longer ones follow it as a message of their own.
const CAPTION: usize = 1024;
/// Messages with a caption remembered, so an edit knows; an older one is edited as plain words.
const CAPTIONED: usize = 256;

/// How the host is set up; the defaults are the desk's.
#[derive(Clone, Debug)]
pub struct Options {
    /// `messenger.json`; `None` keeps everything in memory.
    pub file: Option<PathBuf>,
    /// Where the messenger answers.
    pub base: String,
    /// How long one read waits for a message.
    pub hold: Duration,
    /// How long a pairing waits.
    pub pairing_window: Duration,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            file: None,
            base: TELEGRAM.to_owned(),
            hold: HOLD,
            pairing_window: desk_phone::pairing::PAIRING_WINDOW,
        }
    }
}

pub struct Messenger {
    shared: Arc<Shared>,
    keychain: Option<Arc<dyn Keychain>>,
    options: Options,
}

impl Messenger {
    /// The host over `desk`, reading at once when a bot is connected. The keychain is asked on a
    /// thread of its own, as macOS may ask the person first.
    pub fn new(
        desk: Arc<dyn Desk>,
        keychain: Option<Arc<dyn Keychain>>,
        options: Options,
    ) -> Arc<Self> {
        let store = Store::open(options.file.clone());
        let connected = store.kept.bot.is_some();
        let messenger = Arc::new(Self {
            shared: Arc::new(Shared::new(desk, store)),
            keychain,
            options,
        });
        if connected {
            let waking = Arc::clone(&messenger);
            let _ = thread::Builder::new()
                .name("desk-messenger-start".to_owned())
                .spawn(move || waking.wake());
        }
        messenger
    }

    /// Read again the bot connected before this start.
    fn wake(&self) {
        let turn = lock(&self.shared.reading).turn;
        let token = self.keychain.as_ref().and_then(|k| k.get(TOKEN).ok()?);
        let Some(token) = token else {
            lock(&self.shared.reading).problem = Some(MessengerProblem::Token);
            self.shared.desk.changed(false);
            return;
        };
        // A connect that came first has its own reading.
        if lock(&self.shared.reading).turn == turn {
            self.read(Api::new(&self.options.base, &token));
        }
    }

    /// Begin reading `api`, ending the reading before.
    fn read(&self, api: Api) {
        let turn = {
            let mut reading = lock(&self.shared.reading);
            reading.turn += 1;
            reading.api = Some(api.clone());
            reading.problem = None;
            reading.turn
        };
        poll::start(&self.shared, api, turn, self.options.hold);
    }

    fn begin_pairing(&self, username: &str) {
        let window = self.options.pairing_window;
        let pending = Pending::new(username, SystemTime::now(), window);
        lock(&self.shared.reading).pending = Some(pending);
    }

    /// The bot and the paired chat's number.
    fn paired(&self) -> Result<(Api, i64), Refusal> {
        let api = lock(&self.shared.reading).api.clone();
        let api = api.ok_or(Refusal::NoBot)?;
        let chat = self.shared.chat().ok_or(Refusal::NoChat)?;
        Ok((api, chat.chat))
    }

    /// Send words alone; the message's number.
    fn say(&self, api: &Api, chat: i64, message: &MessengerMessage) -> Result<u64, Refusal> {
        let mut fields = fields(chat, message);
        fields.insert("text".to_owned(), json!(html(&message.text)));
        fields.insert("parse_mode".to_owned(), json!("HTML"));
        let preview = json!({ "is_disabled": true });
        fields.insert("link_preview_options".to_owned(), preview);
        put_choices(&mut fields, &message.choices);
        sent(api.call("sendMessage", Value::Object(fields)))
    }
}

impl MessengerHost for Messenger {
    fn status(&self) -> MessengerStatus {
        let pending = self.shared.pending(SystemTime::now());
        let problem = lock(&self.shared.reading).problem;
        let kept = lock(&self.shared.store).kept.clone();
        let state = match (&kept.bot, problem, &kept.chat) {
            (None, ..) => MessengerState::Off,
            (_, Some(_), _) => MessengerState::Failed,
            (_, None, Some(_)) => MessengerState::On,
            (_, None, None) => MessengerState::Pairing,
        };
        MessengerStatus {
            service: MessengerService::Telegram,
            state,
            problem: kept.bot.is_some().then_some(problem).flatten(),
            bot: kept.bot.map(|b| MessengerBot {
                username: b.username,
                name: b.name,
            }),
            person: kept.chat.map(|c| MessengerPerson {
                name: c.name,
                paired_at: c.paired_at,
            }),
            pairing: pending.as_ref().map(Pending::answer),
        }
    }

    fn connect(&self, token: &str) -> Result<MessengerStatus, Refusal> {
        let keychain = self.keychain.as_ref().ok_or(Refusal::NoKeychain)?;
        let api = Api::new(&self.options.base, token);
        let me = api.call("getMe", json!({})).map_err(refusal)?;
        let username = me["username"].as_str().ok_or(Refusal::Offline)?.to_owned();
        // A bot that answers for a web service is that service's: it is never taken from it.
        let hook = api.call("getWebhookInfo", json!({})).map_err(refusal)?;
        if hook["url"].as_str().is_some_and(|url| !url.is_empty()) {
            return Err(Refusal::Taken);
        }
        // What was written before the bot was the desk's is not for her.
        let last = api.updates(-1, Duration::ZERO).map_err(refusal)?.result;
        let next = last[0]["update_id"].as_i64().map_or(0, |n| n + 1);
        keychain
            .set(TOKEN, token)
            .map_err(|_| Refusal::NoKeychain)?;
        let name = me["first_name"].as_str().unwrap_or(&username).to_owned();
        {
            let mut store = lock(&self.shared.store);
            store.kept = Kept {
                version: 1,
                bot: Some(Bot {
                    username: username.clone(),
                    name,
                }),
                chat: None,
                next,
            };
            store.save();
        }
        self.begin_pairing(&username);
        self.read(api);
        self.shared.desk.changed(false);
        Ok(self.status())
    }

    fn pair(&self) -> Result<MessengerStatus, Refusal> {
        let bot = lock(&self.shared.store).kept.bot.clone();
        self.begin_pairing(&bot.ok_or(Refusal::NoBot)?.username);
        self.shared.desk.changed(false);
        Ok(self.status())
    }

    fn disconnect(&self) -> MessengerStatus {
        {
            let mut reading = lock(&self.shared.reading);
            reading.turn += 1;
            reading.api = None;
            reading.problem = None;
            reading.pending = None;
            reading.captioned.clear();
        }
        {
            let mut store = lock(&self.shared.store);
            store.kept = Kept::default();
            store.save();
        }
        if let Some(keychain) = &self.keychain {
            let _ = keychain.delete(TOKEN);
        }
        self.shared.desk.changed(false);
        self.status()
    }

    fn send(&self, message: &MessengerMessage) -> Result<u64, Refusal> {
        let (api, chat) = self.paired()?;
        if message.shown == MessengerShown::Nothing {
            return self.say(&api, chat, message);
        }
        let mut with = fields(chat, message);
        // Words too long for a caption follow as a message of their own, with the buttons.
        let fits = length(&message.text) <= CAPTION;
        if fits {
            with.insert("caption".to_owned(), json!(html(&message.text)));
            with.insert("parse_mode".to_owned(), json!("HTML"));
            put_choices(&mut with, &message.choices);
        }
        let told = match &message.shown {
            MessengerShown::Video(video) => {
                let seconds = json!(format!("{:.0}", video.seconds).parse::<u64>().unwrap_or(0));
                with.insert("duration".to_owned(), seconds);
                with.insert("supports_streaming".to_owned(), json!(true));
                api.video(&video.path, with)
            }
            MessengerShown::Picture(png) => api.picture(png, with),
            MessengerShown::Nothing => Err(Fault::Refused),
        };
        let id = sent(told)?;
        if !fits {
            return self.say(&api, chat, message);
        }
        let captioned = &mut lock(&self.shared.reading).captioned;
        captioned.insert(id);
        if captioned.len() > CAPTIONED {
            captioned.pop_first();
        }
        Ok(id)
    }

    fn edit(
        &self,
        id: u64,
        text: Option<&str>,
        choices: &[MessengerChoice],
    ) -> Result<(), Refusal> {
        let (api, chat) = self.paired()?;
        let mut fields = Map::new();
        fields.insert("chat_id".to_owned(), json!(chat));
        fields.insert("message_id".to_owned(), json!(id));
        put_choices(&mut fields, choices);
        let captioned = lock(&self.shared.reading).captioned.contains(&id);
        let method = match text {
            None => "editMessageReplyMarkup",
            Some(text) => {
                let (method, field) = if captioned {
                    ("editMessageCaption", "caption")
                } else {
                    ("editMessageText", "text")
                };
                fields.insert(field.to_owned(), json!(html(text)));
                fields.insert("parse_mode".to_owned(), json!("HTML"));
                method
            }
        };
        match api.call(method, Value::Object(fields)) {
            // It is gone, or says this already.
            Ok(_) | Err(Fault::Refused) => Ok(()),
            Err(fault) => Err(refusal(fault)),
        }
    }

    fn typing(&self) -> Result<(), Refusal> {
        let (api, chat) = self.paired()?;
        let params = json!({ "chat_id": chat, "action": "typing" });
        match api.call("sendChatAction", params) {
            Ok(_) | Err(Fault::Refused) => Ok(()),
            Err(fault) => Err(refusal(fault)),
        }
    }
}

/// The fields every message of hers has.
fn fields(chat: i64, message: &MessengerMessage) -> Map<String, Value> {
    let mut fields = Map::new();
    fields.insert("chat_id".to_owned(), json!(chat));
    if message.quiet {
        fields.insert("disable_notification".to_owned(), json!(true));
    }
    fields
}

/// Two buttons share a row; more stand one under the other, so none of their words is cut.
fn put_choices(fields: &mut Map<String, Value>, choices: &[MessengerChoice]) {
    if choices.is_empty() {
        return;
    }
    let row = if choices.len() == 2 { 2 } else { 1 };
    let rows: Vec<Value> = choices
        .chunks(row)
        .map(|row| {
            row.iter()
                .map(|c| json!({ "text": c.label, "callback_data": c.id }))
                .collect()
        })
        .collect();
    let markup = json!({ "inline_keyboard": rows });
    fields.insert("reply_markup".to_owned(), markup);
}

fn sent(told: Result<Value, Fault>) -> Result<u64, Refusal> {
    let message = told.map_err(refusal)?;
    message["message_id"].as_u64().ok_or(Refusal::Offline)
}

fn refusal(fault: Fault) -> Refusal {
    match fault {
        Fault::Token => Refusal::Token,
        Fault::Taken => Refusal::Taken,
        Fault::Offline(_) | Fault::Refused => Refusal::Offline,
    }
}
