//! The programs' own words when a run stops on a limit, as each documents them (versions in ADR
//! 0536), with the window each names when it names one. Matched without case, with either
//! apostrophe.

use desk_bridge::LocalAgentId;

/// Claude Code (its errors reference): the session (five-hour) and weekly limits, the model
/// limits, a gateway's spend limit, and the older "usage limit reached" wording.
const CLAUDE: [(&str, Option<&str>); 6] = [
    ("you've hit your session limit", Some("five_hour")),
    ("you've hit your weekly limit", Some("seven_day")),
    ("you've hit your opus limit", Some("seven_day")),
    ("you've hit your sonnet limit", Some("seven_day")),
    ("usage limit reached", None),
    ("spend limit reached", Some("spend_limit")),
];

/// Codex (`UsageLimitReachedError` in its protocol crate): every variant starts the same.
const CODEX: [(&str, Option<&str>); 1] = [("you've hit your usage limit", None)];

/// Whether `text` is `agent`'s limit message, and the window it names, if it names one.
pub(crate) fn limit_message(agent: LocalAgentId, text: &str) -> Option<Option<&'static str>> {
    let said = text.to_lowercase().replace('\u{2019}', "'");
    let phrases: &[(&str, Option<&str>)] = match agent {
        LocalAgentId::Claude => &CLAUDE,
        LocalAgentId::Codex => &CODEX,
    };
    phrases
        .iter()
        .find(|(phrase, _)| said.contains(phrase))
        .map(|(_, window)| *window)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_program_is_heard_in_its_own_words() {
        let codex = "You\u{2019}ve hit your usage limit. Upgrade to Pro or try again at 1:20 PM.";
        assert_eq!(limit_message(LocalAgentId::Codex, codex), Some(None));
        assert_eq!(
            limit_message(
                LocalAgentId::Claude,
                "You've hit your weekly limit · resets Mon"
            ),
            Some(Some("seven_day"))
        );
        assert_eq!(
            limit_message(LocalAgentId::Claude, "The model is overloaded."),
            None
        );
        assert_eq!(limit_message(LocalAgentId::Codex, "quota reached"), None);
    }
}
