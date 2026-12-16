//! Private commands of the main desktop page. No app frame can choose a model or send it text.
use desk_voice::{Hardware, Player, Voice};
use desk_web::sender::Role;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

pub struct ErisVoice {
    model: Arc<Voice>,
    player: Player,
    downloads: bool,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
enum Action {
    Status,
    Choose {
        version: String,
        local: Option<bool>,
        #[serde(rename = "neverAsk")]
        never_ask: Option<bool>,
    },
    /// "Not now": the question comes back in the next run.
    Later,
    Retry,
    Warm {
        /// For lines asked for piped (ADR 0759).
        pipe: Option<bool>,
    },
    Speak {
        id: String,
        text: String,
        lang: String,
        /// A voice to say it with instead of hers: Settings' sample of another (ADR 0618).
        voice: Option<String>,
        /// Its samples go to the page as `eris://voice-pcm`, which plays them through the
        /// desk's speaker, where the person can cut in over her (ADR 0759).
        pipe: Option<bool>,
    },
    /// The person picks her voice (ADR 0618).
    Pick {
        voice: String,
    },
    Recording {
        id: String,
        key: String,
    },
    Stop {
        id: String,
    },
}

impl ErisVoice {
    /// Nothing is downloaded before the person says yes (ADR 0457), and nothing at all unless
    /// `downloads`.
    pub fn start(pages: crate::host::Pages, downloads: bool) -> Self {
        let model = Voice::open(crate::paths::data_dir().join("eris-voice"), Hardware::mac());
        let exe = std::env::current_exe().unwrap_or_default();
        let helper = crate::paths::resource(&exe, "eris-voice").unwrap_or_default();
        let ended = pages.clone();
        let player = Player::new(helper, move |id, ok| {
            ended.emit(Role::Main, "eris://voice-ended", json!({"id":id,"ok":ok}))
        })
        .with_pcm(move |id, pcm, rate| {
            let piece = json!({"id":id,"pcm":pcm,"rate":rate});
            pages.emit(Role::Main, "eris://voice-pcm", piece)
        });
        let offline = desk_env::HF_HUB_OFFLINE.get().is_some_and(|value| {
            matches!(
                value.to_ascii_lowercase().as_str(),
                "1" | "true" | "yes" | "on"
            )
        });
        Self {
            model,
            player,
            downloads: downloads && !offline,
        }
    }

    fn prepare(&self, retry: bool) {
        if self.downloads {
            self.model.prepare(retry);
        }
    }

    pub fn answer(&self, args: &Value) -> Result<Value, String> {
        let action = serde_json::from_value(args.clone())
            .map_err(|e| format!("invalid Eris voice request: {e}"))?;
        match action {
            Action::Status => {}
            Action::Later => self.model.later(),
            Action::Warm { pipe } => {
                if let Some(dir) = self.model.approved_model() {
                    if pipe == Some(true) {
                        self.player.warm_piped(&dir);
                    } else {
                        self.player.warm(&dir);
                    }
                }
                return Ok(Value::Null);
            }
            Action::Retry => self.prepare(true),
            Action::Choose {
                version,
                local,
                never_ask,
            } => {
                self.model
                    .choose(&version, local, never_ask)
                    .map_err(|e| e.to_string())?;
                if local == Some(false) {
                    self.player.stop(None);
                }
                if local == Some(true) {
                    self.prepare(true);
                }
            }
            Action::Speak {
                id,
                text,
                lang,
                voice,
                pipe,
            } => {
                self.prepare(false);
                let voice = voice.as_deref().filter(|v| desk_voice::voices::offered(v));
                let voice = voice.unwrap_or(self.model.voice());
                let model = self.model.approved_model();
                let said = if pipe == Some(true) {
                    self.player
                        .start_piped(model.as_deref(), &id, &text, &lang, voice)
                } else {
                    self.player
                        .start(model.as_deref(), &id, &text, &lang, voice)
                };
                said.map_err(|e| e.to_string())?;
                return Ok(Value::Null);
            }
            Action::Pick { voice } => self.model.pick(&voice).map_err(|e| e.to_string())?,
            Action::Recording { id, key } => {
                if id.len() > 128
                    || !id.starts_with("recording-")
                    || key.is_empty()
                    || key.len() > 64
                    || !key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                {
                    return Err("invalid first-run recording".into());
                }
                // The first run's lines, and Eris's recorded fixed lines (ADR 0697).
                let path = crate::paths::app_dirs()
                    .into_iter()
                    .flat_map(|dir| {
                        ["onboarding/ui/recordings", "eris/ui/recordings"]
                            .map(|folder| dir.join(folder).join(format!("{key}.wav")))
                    })
                    .find(|path| path.is_file())
                    .ok_or("missing first-run recording")?;
                self.player
                    .recording(&path, &id)
                    .map_err(|e| e.to_string())?;
                return Ok(Value::Null);
            }
            Action::Stop { id } => {
                self.player.stop(Some(&id));
                return Ok(Value::Null);
            }
        }
        serde_json::to_value(self.model.status()).map_err(|e| e.to_string())
    }

    /// The desk ends: what she says, and a download.
    pub fn stop(&self) {
        self.player.stop(None);
        self.model.close();
    }
}
