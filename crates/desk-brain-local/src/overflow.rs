//! Whether a model refused a request because it is longer than it holds (ADR 0893). No code says so
//! for every server: each has its own words, some with what it holds in them, so the words are read.

use desk_brain::BrainFailure;

/// Words that say it alone.
const SAID: [&str; 12] = [
    "context_length_exceeded",
    "exceed_context_size",
    "prompt is too long",
    "prompt too long",
    "input is too long",
    "too many tokens",
    "request too large",
    "request_too_large",
    "request entity too large",
    "payload too large",
    "reduce the length of the messages",
    "maximum prompt length",
];
/// What a model holds, by the names servers give it, and what says that a request passed it.
const HOLDS: [&str; 6] = [
    "context length",
    "context window",
    "context size",
    "context limit",
    "maximum model length",
    "maximum number of tokens",
];
const PASSED: [&str; 10] = [
    "exceed",
    "maximum",
    "longer",
    "too long",
    "too large",
    "larger",
    "greater",
    "overflow",
    "ran out",
    "reduce",
];
/// What stands right before the number of tokens a model holds.
const NAMES: [&str; 12] = [
    "maximum context length is",
    "maximum context length of",
    "maximum prompt length is",
    "maximum model length of",
    "available context size (",
    "context length of only",
    "context length of",
    "context window of",
    "context limit of",
    "tokens allowed (",
    "cannot exceed",
    "limit ",
];

/// None when `failure` is another one, else the tokens the model says it holds, if it says so.
pub fn refused(failure: &BrainFailure) -> Option<Option<u64>> {
    let said = match failure {
        BrainFailure::Unreachable(why) | BrainFailure::Protocol(why) => why,
        BrainFailure::Refused { error, .. } => &error.message,
    };
    too_long(said).then(|| holds(said))
}

/// The line of what a program printed that says the request was too long.
pub fn line(printed: &str) -> Option<&str> {
    printed.lines().map(str::trim).find(|line| too_long(line))
}

fn too_long(said: &str) -> bool {
    let said = said.to_lowercase();
    let any = |of: &[&str]| of.iter().any(|words| said.contains(words));
    any(&SAID) || (any(&HOLDS) && any(&PASSED))
}

fn holds(said: &str) -> Option<u64> {
    let said = said.to_lowercase();
    // "213462 tokens > 200000 maximum" and "188240 + 21333 > 200000".
    if let Some(number) = said.split('>').nth(1).and_then(number) {
        return Some(number);
    }
    let after = |name: &str| number(&said[said.find(name)? + name.len()..]);
    let named = NAMES.into_iter().find_map(after);
    // "too large for model with 32768 maximum context length".
    named.or_else(|| {
        let before = said[..said.find(" maximum")?].split(' ').next_back()?;
        number(before)
    })
}

/// The number `text` begins with, `128,000` and `4k` too: one a window can have.
fn number(text: &str) -> Option<u64> {
    let text = text.trim_start_matches([' ', ':', '(']);
    let end = text.find(|c: char| !c.is_ascii_digit() && c != ',');
    let (digits, rest) = text.split_at(end.unwrap_or(text.len()));
    let number: u64 = digits.replace(',', "").parse().ok()?;
    let number = match rest.starts_with('k') {
        true => number.saturating_mul(1_000),
        false => number,
    };
    (number >= 1_000).then_some(number)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_server_says_it_in_its_own_words() {
        let said = [
            (
                "the server answered 400: This model's maximum context length is 128000 tokens. \
                 However, your messages resulted in 142310 tokens.",
                Some(128_000),
            ),
            (
                "Your input exceeds the context window of this model. Please adjust your input.",
                None,
            ),
            ("Prompt is too long", None),
            (
                "prompt is too long: 213462 tokens > 200000 maximum",
                Some(200_000),
            ),
            (
                "input length and `max_tokens` exceed context limit: 188240 + 21333 > 200000",
                Some(200_000),
            ),
            (
                "request (5012 tokens) exceeds the available context size (4096 tokens), try \
                 increasing it",
                Some(4_096),
            ),
            (
                "the request exceeds the available context size. try increasing the context size",
                None,
            ),
            (
                "The decoder prompt (length 9000) is longer than the maximum model length of 8192.",
                Some(8_192),
            ),
            (
                "Please reduce the length of the messages or completion.",
                None,
            ),
            (
                "The input token count (1200000) exceeds the maximum number of tokens allowed \
                 (1,048,576).",
                Some(1_048_576),
            ),
            (
                "Prompt contains 40000 tokens and 0 draft tokens, too large for model with 32768 \
                 maximum context length",
                Some(32_768),
            ),
            (
                "This model's maximum prompt length is 131072 but the request contains 537812 \
                 tokens.",
                Some(131_072),
            ),
            (
                "The model is loaded with context length of only 4096 tokens, which is not \
                 enough: the context overflows",
                Some(4_096),
            ),
            (
                "Request too large for the model on tokens per min (TPM): Limit 30000, Requested \
                 47711.",
                Some(30_000),
            ),
            ("the server answered 413: Request Entity Too Large", None),
        ];
        for (words, holds) in said {
            let failure = BrainFailure::Unreachable(words.to_owned());
            assert_eq!(refused(&failure), Some(holds), "{words}");
        }
    }

    #[test]
    fn another_failure_is_none_of_it() {
        for words in [
            "the server answered 429: Rate limit reached: Limit 30000, Used 29000, Requested 2000",
            "cannot be reached: connection refused",
            "the server refused the key (401)",
            "Claude Code did not answer within 180s",
            "the server answered 400: Invalid value for tool_choice",
            "the server answered 429: you exceeded your daily token limit",
            "The model is overloaded. Try again later.",
            "",
        ] {
            let failure = BrainFailure::Unreachable(words.to_owned());
            assert_eq!(refused(&failure), None, "{words}");
        }
    }

    #[test]
    fn a_programs_line_is_found_among_the_others() {
        let printed = "OpenAI Codex\n--------\nuser\n  ERROR: Your input exceeds the context \
                       window of this model.\ntokens used\n";
        let found = line(printed).unwrap();
        assert!(found.starts_with("ERROR: Your input"), "{found}");
        assert_eq!(line("OpenAI Codex\ntokens used\n12"), None);
    }
}
