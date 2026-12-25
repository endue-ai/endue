//! What reaches Eris from away: the page a paired phone opens (ADR 0645), the person's chat in
//! their messenger (ADR 0960) and their friends' Erises (ADR 0963), each off until the person turns
//! it on in Settings; and the telephone calls she makes for them, each asked about first (ADR 0966).

use std::path::Path;
use std::sync::Arc;

use desk_call::{Calls, CoreDesk as CallsDesk, Options as CallsOptions};
use desk_core::account::Keychain;
use desk_core::{CallsHost, Core, FriendsHost, MessengerHost, PhoneHost};
use desk_friends::{CoreDesk as FriendsDesk, Friends, Options as FriendsOptions};
use desk_messenger::{CoreDesk as MessengerDesk, Messenger, Options as MessengerOptions};
use desk_phone::{CoreDesk, Options as PhoneOptions, Phone};
use desk_platform::{Platform, Tokens};

/// The phone page over `core` (ADR 0645), its devices in `phone.json`; it listens once switched on.
pub(crate) fn phone(core: &Arc<Core>, data: &Path) -> Arc<Phone> {
    let desk = Arc::new(CoreDesk::new(Arc::clone(core)));
    let options = PhoneOptions {
        file: Some(data.join("phone.json")),
        ..PhoneOptions::default()
    };
    let phone = Phone::new(desk, options);
    core.set_phone(Arc::clone(&phone) as Arc<dyn PhoneHost>);
    phone
}

/// The person's messenger chat over `core` (ADR 0960), its bot in `messenger.json` and the bot's token
/// in `keychain`; nothing is read until they connect a bot.
pub(crate) fn messenger(
    core: &Arc<Core>,
    keychain: Option<Arc<dyn Keychain>>,
    data: &Path,
) -> Arc<Messenger> {
    let desk = Arc::new(MessengerDesk::new(Arc::clone(core)));
    let options = MessengerOptions {
        file: Some(data.join("messenger.json")),
        ..MessengerOptions::default()
    };
    let messenger = Messenger::new(desk, keychain, options);
    core.set_messenger(Arc::clone(&messenger) as Arc<dyn MessengerHost>);
    messenger
}

/// The friends' Erises over `core` (ADR 0963), kept in `friends.json` with the relay's token in
/// `keychain`; `tokens` is the person's session, which gives this Eris her address. Nothing is read
/// until they turn it on.
pub(crate) fn friends(
    core: &Arc<Core>,
    tokens: Arc<dyn Tokens>,
    keychain: Option<Arc<dyn Keychain>>,
    data: &Path,
) -> Arc<Friends> {
    let desk = Arc::new(FriendsDesk::new(Arc::clone(core)));
    let account = Platform::from_env(tokens).ok().map(Arc::new);
    let options = FriendsOptions {
        file: Some(data.join("friends.json")),
        ..FriendsOptions::default()
    };
    let friends = Friends::new(desk, account, keychain, options);
    core.set_friends(Arc::clone(&friends) as Arc<dyn FriendsHost>);
    friends
}

/// The telephone calls Eris makes over `core` (ADR 0966), on this computer's line: none here says what
/// is missing. A call that is on is hung up when this goes.
pub(crate) fn calls(core: &Arc<Core>) -> Arc<Calls> {
    let desk = Arc::new(CallsDesk::new(Arc::clone(core)));
    let calls = Calls::new(desk, desk_call::os(), CallsOptions::default());
    core.set_calls(Arc::clone(&calls) as Arc<dyn CallsHost>);
    calls
}
