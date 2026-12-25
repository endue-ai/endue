//! Who waits for the person's yes: endue AI holds a stranger's first message until the person
//! accepts them and tells nobody, so a thread looks every so often, and at once when Settings shows
//! the friends. A request there lapses after ten minutes; here it waits on, as a yes may be given
//! before or after they ask.

use std::sync::{Arc, Weak};
use std::thread;

use desk_bridge::FriendWaiting;

use crate::handle::{handle_in, person_in};
use crate::shared::{MOST, Shared, lock, now};

/// Look for reading `turn`, until another takes its place.
pub fn start(shared: &Arc<Shared>, turn: u64) {
    let weak = Arc::downgrade(shared);
    let began = thread::Builder::new()
        .name("desk-friends-keeper".to_owned())
        .spawn(move || run(&weak, turn));
    if let Ok(thread) = began {
        lock(&shared.reading).keeper = Some(thread.thread().clone());
    }
}

fn run(shared: &Weak<Shared>, turn: u64) {
    loop {
        let Some(host) = shared.upgrade().filter(|s| s.relay(turn).is_some()) else {
            return;
        };
        host.look();
        let pause = host.options.look;
        drop(host);
        thread::park_timeout(pause);
    }
}

impl Shared {
    /// Look now, as somebody may be reading the list.
    pub fn wake_keeper(&self) {
        if let Some(keeper) = &lock(&self.reading).keeper {
            keeper.unpark();
        }
    }

    /// Those who wait at endue AI and are not known here yet.
    fn look(&self) {
        let (Some(account), Some(me)) = (&self.account, self.me()) else {
            return;
        };
        let said = lock(&self.store).said;
        // Signed out or offline: the next look finds them.
        let Ok(pending) = account.relay_pending(&me.agent) else {
            return;
        };
        for caller in pending.into_iter().take(MOST) {
            let id = caller.caller_did;
            let known = {
                let store = lock(&self.store);
                let kept = &store.kept;
                kept.friends.iter().any(|f| f.id == id)
                    || kept.waiting.iter().any(|w| w.who.id == id)
            };
            if known || id.is_empty() {
                continue;
            }
            let handle = caller.caller_handle.unwrap_or_else(|| handle_in(&id));
            let card = account.relay_card(&handle).ok();
            let name = card.map(|n| person_in(&n)).filter(|n| !n.is_empty());
            let at = now();
            self.waits(
                FriendWaiting {
                    id,
                    handle,
                    name,
                    at,
                },
                None,
                Some(said),
            );
        }
    }
}
