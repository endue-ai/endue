//! On and off: a handle is made or taken up again with the person's session, its token goes to the
//! OS keychain, and the reading begins or ends with it.

use std::sync::Arc;
use std::thread;

use desk_bridge::{FriendsAnsweredData, FriendsProblem, FriendsUnanswered};
use desk_core::FriendsRefusal as Refusal;
use desk_platform::{ErrorKind, Platform, PlatformError, RelayAgent};

use crate::handle::{eris_name, handle_of};
use crate::shared::{Shared, lock};
use crate::store::{Kept, Me};
use crate::{deliver, keeper, poll};

/// The keychain account of the relay's token.
const TOKEN: &str = "friends/relay";

impl Shared {
    /// The person's session, for what endue AI asks the person and not the Eris.
    pub fn session(&self) -> Result<&Arc<Platform>, Refusal> {
        self.account.as_ref().ok_or(Refusal::SignedOut)
    }

    /// Begin, as `name`, with `handle` the first time.
    pub fn turn_on(self: &Arc<Self>, name: &str, handle: Option<&str>) -> Result<(), Refusal> {
        let keychain = self.keychain.as_ref().ok_or(Refusal::NoKeychain)?;
        let account = self.session()?;
        let had = self.me();
        let wanted = match (handle, &had) {
            (Some(typed), _) => handle_of(typed).ok_or(Refusal::Handle)?,
            (None, Some(me)) => me.handle.clone(),
            (None, None) => return Err(Refusal::Handle),
        };
        // Friends know her by the one she has: another is another Eris, after this one is forgotten.
        if had.as_ref().is_some_and(|me| me.handle != wanted) {
            return Err(Refusal::Handle);
        }
        let shown = eris_name(name);
        let same = had;
        let (agent, token) = match &same {
            Some(me) => {
                let token = account.relay_token(&me.agent).map_err(refusal)?;
                (None, token)
            }
            None => {
                let mine = account.relay_agents().map_err(refusal)?;
                match mine.into_iter().find(|a| a.handle == wanted) {
                    // Its messages would go to this computer or that one, as chance has it.
                    Some(agent) if agent.connected => return Err(Refusal::Taken),
                    Some(agent) => {
                        let token = account.relay_token(&agent.agent_id).map_err(refusal)?;
                        (Some(agent), token)
                    }
                    None => {
                        let made = account.make_relay_agent(&shown, &wanted).map_err(refusal)?;
                        (Some(made.agent), made.token)
                    }
                }
            }
        };
        let me = me_of(agent, same.clone(), name).ok_or(Refusal::Offline)?;
        if same.is_none_or(|before| before.name != name) {
            let _ = account.name_relay_agent(&me.agent, &shown);
        }
        keychain
            .set(TOKEN, &token)
            .map_err(|_| Refusal::NoKeychain)?;
        self.keep(|store| {
            store.kept.version = 1;
            store.kept.on = true;
            store.kept.me = Some(me);
            true
        });
        self.read(account, &token);
        Ok(())
    }

    /// Read on after a start of the desk. The keychain may ask the person, and endue AI may be far.
    pub fn wake(self: &Arc<Self>) {
        let kept = lock(&self.store).kept.clone();
        let Some(me) = kept.me.filter(|_| kept.on) else {
            return;
        };
        let turn = lock(&self.reading).turn;
        let kept = self.keychain.as_ref().and_then(|k| k.get(TOKEN).ok()?);
        let token = match (kept, &self.account) {
            (Some(token), _) => Ok(token),
            (None, None) => Err(FriendsProblem::SignedOut),
            (None, Some(account)) => account.relay_token(&me.agent).map_err(|e| match e.kind {
                ErrorKind::SignedOut => FriendsProblem::SignedOut,
                _ => poll::problem(&e),
            }),
        };
        match (token, &self.account) {
            (Ok(token), Some(account)) => {
                if let Some(keychain) = &self.keychain {
                    let _ = keychain.set(TOKEN, &token);
                }
                // A turn on that came first has its own reading.
                if lock(&self.reading).turn == turn {
                    self.read(account, &token);
                }
            }
            (Ok(_), None) => self.stands(Some(FriendsProblem::SignedOut)),
            (Err(problem), _) => self.stands(Some(problem)),
        }
    }

    /// Begin reading with `token`, ending the reading before, and go on with what was being sent.
    fn read(self: &Arc<Self>, account: &Platform, token: &str) {
        let turn = {
            let mut reading = lock(&self.reading);
            reading.turn += 1;
            reading.relay = Some(account.relay(token));
            reading.problem = None;
            reading.begun = true;
            reading.turn
        };
        poll::start(self, turn);
        keeper::start(self, turn);
        let sending = lock(&self.store).kept.sending.clone();
        for each in sending {
            deliver::start(self, each, turn);
        }
    }

    /// Stop: nobody reaches this Eris. With `forget` nothing of it stays on this computer.
    pub fn turn_off(&self, forget: bool) {
        {
            let mut reading = lock(&self.reading);
            reading.turn += 1;
            reading.relay = None;
            reading.problem = None;
            if let Some(keeper) = reading.keeper.take() {
                keeper.unpark();
            }
        }
        let me = self.me();
        let mut sending = Vec::new();
        self.keep(|store| {
            sending = std::mem::take(&mut store.kept.sending);
            store.kept.on = false;
            if forget {
                store.kept = Kept::default();
            }
            true
        });
        for lost in sending {
            self.answered(FriendsAnsweredData {
                task: lost.task,
                message: None,
                waiting: None,
                problem: Some(FriendsUnanswered::Offline),
            });
        }
        if let Some(keychain) = &self.keychain {
            let _ = keychain.delete(TOKEN);
        }
        // endue AI is told to turn messages away too; without a token here none is read either way.
        if let (Some(account), Some(me)) = (self.account.clone(), me) {
            let _ = thread::Builder::new()
                .name("desk-friends-stop".to_owned())
                .spawn(move || account.stop_relay(&me.agent));
        }
        self.desk.changed(None);
    }
}

fn me_of(agent: Option<RelayAgent>, before: Option<Me>, name: &str) -> Option<Me> {
    let name = name.to_owned();
    match agent {
        Some(agent) => Some(Me {
            agent: agent.agent_id,
            address: agent.did,
            handle: agent.handle,
            name,
        }),
        None => before.map(|me| Me { name, ..me }),
    }
}

/// Why endue AI did not do what the person's session asked.
pub fn refusal(error: PlatformError) -> Refusal {
    if let Some(code) = error.code.as_deref() {
        match code {
            "ENDUE_ID_HANDLE_TAKEN" | "ENDUE_ID_AGENT_REGISTERED" => return Refusal::Taken,
            "ENDUE_ID_HANDLE_INVALID" | "ENDUE_ID_HANDLE_TOO_LONG" | "ENDUE_ID_HANDLE_RESERVED" => {
                return Refusal::Handle;
            }
            _ => {}
        }
    }
    match error.kind {
        ErrorKind::SignedOut => Refusal::SignedOut,
        ErrorKind::Forbidden => Refusal::Refused,
        ErrorKind::Invalid => Refusal::Handle,
        ErrorKind::Conflict => Refusal::Taken,
        ErrorKind::NotFound => Refusal::Nobody,
        ErrorKind::RateLimited { .. } | ErrorKind::Offline | ErrorKind::Failed => Refusal::Offline,
    }
}
