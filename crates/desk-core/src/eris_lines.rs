//! What Eris says when a turn cannot go as asked (conversation.rs, core_ask.rs, brain_choice.rs).

use desk_brain::{BrainFailure, Unavailable};
use desk_bridge::BrainTurnReason;

use crate::language::Language;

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
/// The runtime's command Eris checks a task with before she says it is done (ADR 0671).
pub const CHECK_COMMAND: &str = "desk.eris.check";
/// What the brain reads before the person's line when its turn changed something and it answered
/// without checking (ADR 0671): asked once, with the turn's tools.
pub const CHECK_LINE: &str = "[Before you tell the person the line below is done, check it. \
Split what they asked into its parts and match each part to what a tool answered in this turn; \
read something back when no answer shows it. Call desk_eris_check with each part, its state (met, \
fixed or missing) and the evidence. Fix a missed part once if you can and call desk_eris_check \
again. Then answer: never say that something is done when it is not, name what is missing \
plainly, and end with one short sentence on what you checked. Where desk_eris_check takes thenSay, \
give your answer there.]\n\
[The person says:]\n";
/// What Eris says first when another brain answers in place of the chosen one, which cannot be
/// reached (ADR 0094, ADR 0405); once, until the chosen brain answers again.
pub const FALLBACK_LINE: &str =
    "I can't reach the brain you chose right now, so I'm answering with another one.";
/// What Eris says when the person's endue plan does not include endue AI's models (ADR 0884).
pub const PLAN_LINE: &str = "Your endue plan doesn't include the models I think with. Upgrade to Pro at endue.ai, then ask me again.";
/// What Eris says when the model chosen for her is not on the person's endue plan (ADR 0884).
pub const MODEL_LINE: &str = "The model chosen for me isn't on your endue plan. Pick another one for me, or change your plan at endue.ai.";
/// What Eris says when the person's endue account has no credits left (ADR 0884).
pub const CREDITS_LINE: &str = "You're out of endue credits, so I can't do that now. Add credits at endue.ai, then ask me again.";

/// What Eris says when nobody is signed in to the Codex chosen for her (ADR 0902).
pub const CODEX_SIGN_IN_LINE: &str = "Codex isn't signed in on this computer. Run codex login in a terminal, or choose another brain for me.";
/// What Eris says when nobody is signed in to the Claude Code chosen for her (ADR 0902).
pub const CLAUDE_SIGN_IN_LINE: &str = "Claude Code isn't signed in on this computer. Run claude in a terminal and sign in, or choose another brain for me.";

/// What Eris says when the brain chosen cannot answer for a reason the person can fix and no brain
/// stood in (ADR 0884, ADR 0902): the line that says why and what fixes it, and the reason the turn
/// ends with. None for any other failure.
pub fn unavailable_line(failure: &BrainFailure) -> Option<(&'static str, BrainTurnReason)> {
    let BrainFailure::Unreachable(why) = failure else {
        return None;
    };
    Some(match Unavailable::of(why)? {
        Unavailable::SignedOut => (SIGN_IN_LINE, BrainTurnReason::SignedOut),
        Unavailable::Plan => (PLAN_LINE, BrainTurnReason::NoBrain),
        Unavailable::Model => (MODEL_LINE, BrainTurnReason::NoBrain),
        Unavailable::Credits => (CREDITS_LINE, BrainTurnReason::NoBrain),
        Unavailable::CodexSignedOut => (CODEX_SIGN_IN_LINE, BrainTurnReason::NoBrain),
        Unavailable::ClaudeSignedOut => (CLAUDE_SIGN_IN_LINE, BrainTurnReason::NoBrain),
    })
}

/// The desk's own words for a turn, including the introduction to a fallback brain.
pub(crate) fn localized(line: &'static str, language: Option<Language>) -> &'static str {
    let [ko, ja, zh, fr, de] = match line {
        FALLBACK_LINE => [
            "지금은 선택한 두뇌에 연결할 수 없어서 다른 두뇌로 답할게요.",
            "選んだ頭脳に今は接続できないので、別の頭脳でお答えします。",
            "现在连不上你选择的大脑，我先用另一个来回答。",
            "Je n’arrive pas à joindre le cerveau que vous avez choisi, je réponds avec un autre.",
            "Das gewählte Gehirn ist gerade nicht erreichbar, ich antworte mit einem anderen.",
        ],
        OFFLINE_LINE => [
            "지금은 endue에 연결할 수 없어요. 연결을 확인하면 이어서 이야기할게요.",
            "今は endue に接続できません。接続を確認できたら、続きからお話しします。",
            "现在连不上 endue。请检查网络连接，之后我们接着聊。",
            "Je n’arrive pas à joindre endue. Vérifiez votre connexion et nous reprendrons là où nous en étions.",
            "Ich erreiche endue gerade nicht. Prüfen Sie Ihre Verbindung, dann machen wir weiter.",
        ],
        READ_ONLY_LINE => [
            "다른 데스크에서 이 대화를 열었어요. 여기에서는 읽기만 할 수 있어요.",
            "この会話は別のデスクで開かれています。ここでは読むことだけできます。",
            "这段对话已在另一个工作台打开，这里只能查看。",
            "Cette conversation est ouverte sur un autre poste. Ici, vous pouvez seulement la lire.",
            "Diese Unterhaltung ist auf einem anderen Gerät geöffnet. Hier können Sie sie nur lesen.",
        ],
        FAILED_LINE => [
            "답변하는 중에 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
            "こちらで問題が起きました。少ししてからもう一度お試しください。",
            "我这边出了点问题。请稍后再试一次。",
            "Un problème est survenu de mon côté. Réessayez dans un instant.",
            "Bei mir ist etwas schiefgegangen. Versuchen Sie es gleich noch einmal.",
        ],
        SIGN_IN_LINE => [
            "endue로 답하려면 왼쪽 아래 계정에서 로그인해 주세요.",
            "endue で答えられるように、左下のアカウントからサインインしてください。",
            "请在左下角的账户处登录 endue，我才能用它来回答。",
            "Connectez-vous à endue pour que je puisse répondre avec. Votre compte est en bas à gauche.",
            "Melden Sie sich bei endue an, damit ich damit antworten kann. Ihr Konto ist unten links.",
        ],
        TOO_MANY_LINE => [
            "이 요청을 처리하는 데 너무 많은 단계가 필요했어요. 다른 방식으로 물어봐 주세요.",
            "やり取りが多くなりすぎました。別の聞き方でお試しください。",
            "这个请求来回太多次了。请换个方式问我。",
            "J’ai fait trop d’allers-retours pour cette demande. Essayez de la formuler autrement.",
            "Das hat zu viele Schritte gebraucht. Fragen Sie bitte anders.",
        ],
        PLAN_LINE => [
            "지금 endue 요금제에는 제가 쓰는 모델이 들어 있지 않아요. endue.ai에서 Pro로 올린 뒤 다시 말해 주세요.",
            "今の endue のプランには、私が使うモデルが含まれていません。endue.ai で Pro にしてから、もう一度話しかけてください。",
            "你当前的 endue 套餐不包含我使用的模型。请在 endue.ai 升级到 Pro，然后再跟我说一次。",
            "Votre forfait endue n’inclut pas les modèles avec lesquels je réfléchis. Passez à Pro sur endue.ai, puis redemandez-moi.",
            "Ihr endue-Tarif enthält die Modelle nicht, mit denen ich denke. Wechseln Sie auf endue.ai zu Pro und fragen Sie mich dann noch einmal.",
        ],
        MODEL_LINE => [
            "저에게 고른 모델은 지금 endue 요금제에 없어요. 다른 모델을 골라 주시거나 endue.ai에서 요금제를 바꿔 주세요.",
            "私に選ばれたモデルは、今の endue のプランにありません。別のモデルを選ぶか、endue.ai でプランを変更してください。",
            "为我选择的模型不在你当前的 endue 套餐里。请为我换一个模型，或在 endue.ai 更改套餐。",
            "Le modèle choisi pour moi n’est pas dans votre forfait endue. Choisissez-en un autre, ou changez de forfait sur endue.ai.",
            "Das für mich gewählte Modell ist nicht in Ihrem endue-Tarif. Wählen Sie ein anderes oder ändern Sie Ihren Tarif auf endue.ai.",
        ],
        CREDITS_LINE => [
            "endue 크레딧이 다 떨어져서 지금은 할 수 없어요. endue.ai에서 크레딧을 충전한 뒤 다시 말해 주세요.",
            "endue のクレジットがなくなったため、今はできません。endue.ai でクレジットを追加してから、もう一度話しかけてください。",
            "你的 endue 点数已用完，现在做不了。请在 endue.ai 充值点数，然后再跟我说一次。",
            "Vous n’avez plus de crédits endue, je ne peux donc pas le faire maintenant. Ajoutez des crédits sur endue.ai, puis redemandez-moi.",
            "Ihre endue-Credits sind aufgebraucht, deshalb kann ich das gerade nicht. Laden Sie auf endue.ai Credits auf und fragen Sie mich dann noch einmal.",
        ],
        CODEX_SIGN_IN_LINE => [
            "이 컴퓨터의 Codex에 로그인되어 있지 않아요. 터미널에서 codex login을 실행하거나 다른 두뇌를 골라 주세요.",
            "このコンピューターの Codex にはサインインしていません。ターミナルで codex login を実行するか、別の頭脳を選んでください。",
            "这台电脑上的 Codex 还没有登录。请在终端运行 codex login，或为我选择另一个大脑。",
            "Codex n’est pas connecté sur cet ordinateur. Lancez codex login dans un terminal, ou choisissez un autre cerveau pour moi.",
            "Codex ist auf diesem Computer nicht angemeldet. Führen Sie codex login in einem Terminal aus oder wählen Sie ein anderes Gehirn für mich.",
        ],
        CLAUDE_SIGN_IN_LINE => [
            "이 컴퓨터의 Claude Code에 로그인되어 있지 않아요. 터미널에서 claude를 실행해 로그인하거나 다른 두뇌를 골라 주세요.",
            "このコンピューターの Claude Code にはサインインしていません。ターミナルで claude を実行してサインインするか、別の頭脳を選んでください。",
            "这台电脑上的 Claude Code 还没有登录。请在终端运行 claude 并登录，或为我选择另一个大脑。",
            "Claude Code n’est pas connecté sur cet ordinateur. Lancez claude dans un terminal et connectez-vous, ou choisissez un autre cerveau pour moi.",
            "Claude Code ist auf diesem Computer nicht angemeldet. Führen Sie claude in einem Terminal aus und melden Sie sich an, oder wählen Sie ein anderes Gehirn für mich.",
        ],
        _ => return line,
    };
    match language {
        None | Some(Language::En) => line,
        Some(Language::Ko) => ko,
        Some(Language::Ja) => ja,
        Some(Language::Zh) => zh,
        Some(Language::Fr) => fr,
        Some(Language::De) => de,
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
