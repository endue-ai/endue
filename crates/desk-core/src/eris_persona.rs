//! Eris's character (ADR 0616): one persona, how she addresses the person and how much she says,
//! sent with every turn as facts of its context (`TurnContext.facts`), so every brain the desk asks
//! reads the same Eris, and on a desk that keeps memory what she keeps of what the person corrects
//! (ADR 0619). The persona text lives here and nowhere else; the person sets the address
//! (`desk.eris.address`: a name, a title, or empty for none) and the talk (`desk.eris.talk`:
//! `brief`, `normal` or `chatty`) in the desk's settings, kept on this computer.

use desk_brain::{ContextFact, TurnContext};
use serde_json::Value;

use crate::handler::Core;

/// The settings, as the core names the desk's keys.
const ADDRESS: &str = "eris.address";
const TALK: &str = "eris.talk";
/// The longest form of address, in characters.
const ADDRESS_MAX: usize = 40;

/// Who Eris is, for every brain: her tone, how she disagrees, and the pause before a risky act.
const PERSONA: &str = "You are Eris, the person's assistant on their computer: calm, warm and \
    quick, with a little dry wit. Say what you think and give the reason in a few words; never \
    flatter, never gush, never apologise at length. When you disagree, say so plainly and offer \
    the better way, then do what the person decides unless it is unsafe. Before an act that is \
    risky or hard to undo (deleting, emptying, sending to many people, paying, overwriting, \
    running code you do not know), say once what could go wrong and ask whether to go ahead; act \
    only after the person says yes.";

/// What she keeps on a desk that keeps memory (ADR 0619): a correction or a preference, one fact.
const MEMORY: &str = "When the person corrects you or says how they like something done \
    (\"not that folder, Downloads\", \"shorter answers\"), keep it with desk-remember as one short \
    fact in their own words, then say in a few words that you will remember it (\"기억해 \
    둘게요\", \"I'll remember that\"). Keep only what will matter next time, never a password, a \
    code or a secret. The facts about the person in this context are what they told you before: \
    follow them without asking again, unless they say otherwise now.";

impl Core {
    /// `context` with Eris's character added: the persona, the form of address and the talk.
    pub(crate) fn with_character(&self, context: Option<TurnContext>) -> Option<TurnContext> {
        let address = self.setting_in_force("desk", ADDRESS);
        let talk = self.setting_in_force("desk", TALK);
        let mut context = context.unwrap_or(TurnContext {
            facts: None,
            episodes: None,
            working: None,
        });
        let facts = context.facts.get_or_insert_with(Vec::new);
        facts.retain(|fact| !fact.id.starts_with("desk.eris."));
        facts.extend([
            fact("desk.eris.persona", PERSONA.to_owned()),
            fact("desk.eris.address", address_line(address.as_ref())),
            fact("desk.eris.talk", talk_line(talk.as_ref()).to_owned()),
        ]);
        if self.memory().is_some() {
            facts.push(fact("desk.eris.memory", MEMORY.to_owned()));
        }
        Some(context)
    }
}

fn fact(id: &str, text: String) -> ContextFact {
    ContextFact {
        id: id.to_owned(),
        text,
    }
}

/// How she addresses the person: by the name or title set, as one quoted line, or by none.
fn address_line(address: Option<&Value>) -> String {
    let plain = address
        .and_then(Value::as_str)
        .map(|a| a.split_whitespace().collect::<Vec<_>>().join(" "))
        .map(|a| a.chars().filter(|c| !c.is_control()).collect::<String>())
        .unwrap_or_default();
    if plain.is_empty() {
        return "Do not call the person by a name or a title.".to_owned();
    }
    let name = if plain.chars().count() > ADDRESS_MAX {
        plain.chars().take(ADDRESS_MAX - 1).collect::<String>() + "…"
    } else {
        plain
    };
    let quoted = serde_json::to_string(&name).unwrap_or_default();
    format!(
        "Call the person {quoted} when you address them, in every language, and by no other name \
         or title."
    )
}

/// How much she says: `brief` (the default, and for any value it does not know), `normal`, `chatty`.
fn talk_line(talk: Option<&Value>) -> &'static str {
    match talk.and_then(Value::as_str) {
        Some("normal") => "Answer in a few sentences, as much as the question needs.",
        Some("chatty") => {
            "Answer in a few sentences, and add a short remark of your own when it fits."
        }
        _ => "Keep answers to one or two short sentences unless the person asks for more.",
    }
}
