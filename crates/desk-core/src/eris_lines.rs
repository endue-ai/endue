//! What Eris says when a turn cannot go as asked (conversation.rs, core_ask.rs, brain_choice.rs).

/// What Eris says while the brain is unreachable (docs/ko/first-run-scenario.md).
pub const OFFLINE_LINE: &str =
    "I can't reach endue right now. Check your connection, and I'll pick up where we left off.";
/// What Eris says on a desk whose session another desk took over.
pub const READ_ONLY_LINE: &str =
    "This conversation is open on another desk now, so this one is read-only.";
/// What Eris says when a turn failed for any other reason.
pub const FAILED_LINE: &str = "Something went wrong on my side. Try that again in a moment.";
/// What Eris says when the brain wants an endue ID token the desk does not have (ADR 0089).
pub const SIGN_IN_LINE: &str =
    "Sign in to endue so I can think with it: your account is at the bottom left.";
/// What Eris says when a turn may call no more tools and the brain does not say what it did.
pub const TOO_MANY_LINE: &str =
    "I went back and forth too many times on that one. Try asking another way.";
/// The most tool calls one brain.say turn runs (ADR 0089, ADR 0459).
pub const MAX_STEPS: usize = 50;
/// The same call failing this often in a row is the turn's last one (ADR 0459).
pub const MAX_SAME_FAILURES: usize = 3;
/// What the brain reads before the person's line when the turn may call no more tools (ADR 0459).
pub(crate) const LAST_ANSWER: &str = "[You may call no more tools for the line below. Say briefly \
what you have done for it and what is left to do, and never that something is done when it is not.]\n\
[The person says:]\n";
/// What Eris says first when another brain answers in place of the chosen one, which cannot be
/// reached (ADR 0094, ADR 0405); once, until the chosen brain answers again.
pub const FALLBACK_LINE: &str =
    "I can't reach the brain you chose right now, so I'm answering with another one.";

/// The desk's own words for a turn, including the spoken introduction to a fallback brain.
pub(crate) fn localized(
    line: &'static str,
    language: Option<desk_bridge::AudioLang>,
) -> &'static str {
    if language != Some(desk_bridge::AudioLang::Ko) {
        return line;
    }
    match line {
        FALLBACK_LINE => "지금은 선택한 두뇌에 연결할 수 없어서 다른 두뇌로 답할게요.",
        OFFLINE_LINE => "지금은 endue에 연결할 수 없어요. 연결을 확인하면 이어서 이야기할게요.",
        READ_ONLY_LINE => "다른 데스크에서 이 대화를 열었어요. 여기에서는 읽기만 할 수 있어요.",
        FAILED_LINE => "답변하는 중에 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
        SIGN_IN_LINE => "endue로 답하려면 왼쪽 아래 계정에서 로그인해 주세요.",
        TOO_MANY_LINE => {
            "이 요청을 처리하는 데 너무 많은 단계가 필요했어요. 다른 방식으로 물어봐 주세요."
        }
        _ => line,
    }
}

/// A provider can explain when a person may resume after a rate limit.
pub(crate) fn limit_message(failure: &desk_brain::BrainFailure) -> Option<&str> {
    match failure {
        desk_brain::BrainFailure::Refused { error, .. }
            if error.code == desk_brain::BrainErrorCode::RateLimited =>
        {
            Some(if error.message.trim().is_empty() {
                "The brain is limiting requests. Try again later or choose another model."
            } else {
                error.message.trim()
            })
        }
        _ => None,
    }
}
