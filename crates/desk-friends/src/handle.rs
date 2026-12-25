//! Handles, addresses and names on the relay: what a person types as a handle, the lasting address
//! that belongs to one, the name an Eris is registered under, and what the person sees a friend
//! called.

use desk_bridge::Friend;

/// What an Eris's name on the relay begins with, so that another tells her person's name from it.
const HERS: &str = "Eris · ";
/// The longest handle.
const MOST: usize = 32;
/// The longest name of a person, in characters.
pub const NAME: usize = 40;

/// `typed` as a handle: without spaces around it or an @, in small letters. None when it cannot be
/// one.
pub fn handle_of(typed: &str) -> Option<String> {
    let handle = typed.trim().trim_start_matches('@').to_ascii_lowercase();
    let plain = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit();
    let fits = (1..=MOST).contains(&handle.len())
        && handle.chars().all(|c| plain(c) || c == '-')
        && handle.starts_with(plain)
        && handle.ends_with(plain);
    fits.then_some(handle)
}

/// The address of `handle` beside `own`, an address of the same endue ID.
pub fn address_of(own: &str, handle: &str) -> Option<String> {
    let (host, _) = own.rsplit_once(':')?;
    Some(format!("{host}:{handle}"))
}

/// What to call an address that came without its handle.
pub fn handle_in(address: &str) -> String {
    desk_text::line(address.rsplit(':').next().unwrap_or(address), 64)
}

/// The name her person `name`'s Eris is registered under.
pub fn eris_name(name: &str) -> String {
    format!("{HERS}{name}")
}

/// The person's name in the name of an agent; empty when it shows none.
pub fn person_in(agent: &str) -> String {
    desk_text::line(agent.trim().strip_prefix(HERS).unwrap_or(agent), NAME)
}

/// `friend` as the person sees them among `friends`. A name is its owner's to choose and to change,
/// so one who calls themselves what another friend does goes by the handle as well.
pub fn told_apart(friend: &Friend, friends: &[Friend]) -> Friend {
    let name = desk_text::line(&friend.name, NAME);
    let same = |other: &Friend| other.id != friend.id && bare(&other.name) == bare(&name);
    let name = if friends.iter().any(same) {
        let handle = format!("(@{})", friend.handle);
        let room = NAME.saturating_sub(handle.chars().count() + 1).max(4);
        desk_text::line(&format!("{} {handle}", desk_text::line(&name, room)), NAME)
    } else {
        name
    };
    Friend {
        name,
        ..friend.clone()
    }
}

/// `name` as two are compared: its letters and numbers alone, in any case.
fn bare(name: &str) -> String {
    name.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_handle_is_what_the_person_means_by_it() {
        assert_eq!(handle_of(" @Mina-Mac ").as_deref(), Some("mina-mac"));
        assert_eq!(handle_of("a").as_deref(), Some("a"));
        let long = "a".repeat(33);
        for no in [
            "",
            "@",
            "-a",
            "a-",
            "mina mac",
            "민아",
            "a_b",
            long.as_str(),
        ] {
            assert_eq!(handle_of(no), None, "{no}");
        }
    }

    #[test]
    fn an_address_keeps_its_host_and_a_name_its_person() {
        let own = "did:wba:endue.id:agents:mina-mac";
        let his = address_of(own, "joon").unwrap();
        assert_eq!(his, "did:wba:endue.id:agents:joon");
        assert_eq!(handle_in(&his), "joon");
        assert_eq!(address_of("nothing", "joon"), None);
        assert_eq!(person_in(&eris_name("지민")), "지민");
        assert_eq!(person_in("Another\u{7} agent"), "Another agent");
        assert_eq!(person_in("Eris · \u{202e}준\u{2028}김"), "준 김");
        assert_eq!(person_in("Eris · \u{3164}\u{e0041}"), "");
        assert_eq!(
            person_in(&eris_name(&"가".repeat(50))).chars().count(),
            NAME
        );
    }

    #[test]
    fn friends_of_one_name_go_by_their_handles_too() {
        let friend = |handle: &str, name: &str| Friend {
            id: format!("did:wba:endue.id:agents:{handle}"),
            handle: handle.to_owned(),
            name: name.to_owned(),
            since: "2026-12-25T00:00:00Z".to_owned(),
            free_times: true,
        };
        let long = "a".repeat(32);
        let friends = [
            friend("mina", "Mina Kim"),
            friend("joon", "mina\u{200d}  kim."),
            friend(&long, "MINA KIM"),
            friend("sora", "소라"),
        ];
        let names: Vec<String> = friends
            .iter()
            .map(|f| told_apart(f, &friends).name)
            .collect();
        assert_eq!(names[0], "Mina Kim (@mina)");
        assert_eq!(names[1], "mina\u{200d} kim. (@joon)");
        assert_eq!(names[2], format!("MIN… (@{long})"));
        assert_eq!(names[3], "소라");
        assert!(names.iter().all(|name| name.chars().count() <= NAME));
        assert_eq!(told_apart(&friends[0], &friends[..1]).name, "Mina Kim");
    }
}
