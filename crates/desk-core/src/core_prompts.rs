//! Prompting through events: a perm.request becomes one `perm.prompt` addressed to every caller
//! holding perm:manage, and the first perm.answer decides. The requester's thread waits on a channel
//! of its own, with no core lock held and no timeout, so hosts call `Core::handle` off their UI
//! thread. A prompt goes out only when a router reads addressed events (`subscribe_addressed`):
//! without one no holder could hear it, so the `Prompter` decides, as it does with no holder.
//! The prompt policy (`prompt_policy`) runs under the same lock: a request the person refused
//! earlier never prompts, an identical request waits for the prompt already out, and a third folder
//! under one parent offers the parent. The review of an app Eris made is a prompt too
//! (`core_app_review`, ADR 0949): one per app, which all its requests wait for, answered by Allow
//! or Don't allow for all it declares; nobody needs to wait on it.

use std::collections::BTreeMap;
use std::sync::MutexGuard;
use std::sync::mpsc::{self, Sender};

use desk_bridge::{
    AppReview, BridgeEvent, ErrorCode, Grant, GrantDuration, PendingKind, PermAnswerParams,
    PermAnswerResult, PermPromptData, PermPromptEvent, Permission,
};

use crate::core_perm::perm_manage;
use crate::handler::{Answer, Core, error, json};
use crate::perm::Target;
use crate::prompt_policy::Policy;

/// How a prompt ended.
#[derive(Clone)]
pub(crate) enum Outcome {
    Granted(Grant),
    Refused,
    /// The person refused this caller this permission earlier in the session: nobody was asked.
    RefusedEarlier,
    /// The requester unloaded first.
    Withdrawn,
    /// No perm:manage holder can hear it: the Prompter decides.
    Unheard,
    /// The person answered an app's review: whether they allowed it, which made its grants.
    Reviewed(bool),
}

/// A prompt that is out, as its perm.prompt said it and in the order prompts went out, with every
/// identical request waiting for its answer.
struct Waiting {
    seq: u64,
    data: PermPromptData,
    replies: Vec<Sender<Outcome>>,
}

impl Waiting {
    fn tell(&self, outcome: &Outcome) {
        for reply in &self.replies {
            let _ = reply.send(outcome.clone());
        }
    }
}

/// The prompts waiting for an answer, by id, and the policy's memory.
#[derive(Default)]
pub(crate) struct Prompts {
    next: u64,
    waiting: BTreeMap<String, Waiting>,
    policy: Policy,
}

/// What a prompt asks: of whom, for what, why and for how long, and an app's review.
struct Asked<'a> {
    caller: &'a str,
    permission: &'a Permission,
    reason: &'a str,
    duration: GrantDuration,
    review: Option<AppReview>,
}

/// The desk socket's caller (`desk-ipc`): every program the person runs that opens the socket.
const SOCKET: &str = "cli";

impl Core {
    /// Prompt the perm:manage holders and wait for the first answer.
    pub(crate) fn prompt(
        &self,
        caller: &str,
        permission: &Permission,
        reason: &str,
        duration: GrantDuration,
    ) -> Outcome {
        let (reply, answered) = mpsc::channel();
        let asked = Asked {
            caller,
            permission,
            reason,
            duration,
            review: None,
        };
        if let Some(now) = self.raise(asked, Some(reply)) {
            return now;
        }
        self.while_asking(|| answered.recv())
            .unwrap_or(Outcome::Withdrawn)
    }

    /// Put the review of `caller`, an app Eris made, in front of the person, for `permission`, the
    /// one it asked for first: one prompt, which every request of the app waits for while it is
    /// out. With `reply` a requester waits on it. The outcome when nobody can be asked.
    pub(crate) fn raise_review(
        &self,
        caller: &str,
        permission: &Permission,
        review: AppReview,
        reply: Option<Sender<Outcome>>,
    ) -> Option<Outcome> {
        let asked = Asked {
            caller,
            permission,
            reason: "",
            duration: GrantDuration::Always,
            review: Some(review),
        };
        self.raise(asked, reply)
    }

    /// Send `asked` out as a perm.prompt, or join the same one already out, `reply` waiting on it;
    /// the outcome when it is decided without one.
    fn raise(&self, asked: Asked<'_>, reply: Option<Sender<Outcome>>) -> Option<Outcome> {
        let Asked {
            caller, permission, ..
        } = asked;
        let reviewing = asked.review.is_some();
        let mut prompts = self.prompts();
        if !reviewing && prompts.policy.refused_earlier(caller, permission) {
            return Some(Outcome::RefusedEarlier);
        }
        let holders = self.answerers();
        if holders.is_empty() || !self.events().has_router() {
            return Some(Outcome::Unheard);
        }
        let same = prompts.waiting.values_mut().find(|w| {
            w.data.caller == caller
                && w.data.review.is_some() == reviewing
                && (reviewing || w.data.permission == *permission)
        });
        if let Some(waiting) = same {
            waiting.replies.extend(reply);
            return None;
        }
        let offerable = |parent: &str| self.offerable(parent);
        let parent = (!reviewing)
            .then(|| prompts.policy.parent_offer(caller, permission, offerable))
            .flatten()
            // Never beyond an agent's allowlist (ADR 0072).
            .filter(|offer| self.capped(caller, offer).is_none());
        prompts.next += 1;
        let prompt_id = crate::unguessable::id("p", prompts.next);
        let data = PermPromptData {
            prompt_id: prompt_id.clone(),
            caller: caller.to_owned(),
            permission: permission.clone(),
            reason: (!asked.reason.is_empty()).then(|| asked.reason.to_owned()),
            duration: asked.duration,
            parent,
            review: asked.review,
        };
        let event = BridgeEvent::PermPrompt(PermPromptEvent {
            event: Default::default(),
            data: data.clone(),
        });
        let waiting = Waiting {
            seq: prompts.next,
            data,
            replies: reply.into_iter().collect(),
        };
        prompts.waiting.insert(prompt_id.clone(), waiting);
        if self.events().route(holders, event) == 0 {
            prompts.waiting.remove(&prompt_id);
            return Some(Outcome::Unheard);
        }
        None
    }

    /// The person's decision, from a perm:manage holder, for every request waiting on the prompt.
    /// The grants are made before this returns: one for all, or one each for a `once` answer, so
    /// every call the requests were made for can run. A refusal is remembered.
    /// Let the desk socket's caller (`cli`) grant, answer prompts and approve: what a test harness
    /// that started the desk asks for (`DESK_SOCKET_ANSWERS=1`, `desk-boot`). Off, any program the
    /// person runs reaches the socket, so none of them answers for the person.
    pub fn with_socket_answers(self, on: bool) -> Self {
        self.socket_answers
            .store(on, std::sync::atomic::Ordering::Relaxed);
        self
    }

    /// Refuse `caller` an answer only the person gives (perm.grant, perm.answer, perm.approve) when
    /// it is the desk socket's and the desk was not started to let it.
    /// Who answers the person's questions and approvals: the holders of perm:manage, the desk
    /// socket among them only when the desk was started to let it answer (`may_answer`). A holder
    /// that may not answer is never waited on.
    pub(crate) fn answerers(&self) -> Vec<String> {
        let mut holders = self.holders(&perm_manage());
        if !self
            .socket_answers
            .load(std::sync::atomic::Ordering::Relaxed)
        {
            holders.retain(|caller| caller != SOCKET);
        }
        holders
    }

    pub(crate) fn may_answer(&self, caller: &str) -> Result<(), desk_bridge::BridgeError> {
        let socket = caller == SOCKET;
        if socket
            && !self
                .socket_answers
                .load(std::sync::atomic::Ordering::Relaxed)
        {
            let why = "the desk socket grants nothing and answers no question for the person";
            return Err(crate::handler::error(
                desk_bridge::ErrorCode::PermissionDenied,
                why.to_owned(),
            ));
        }
        Ok(())
    }

    pub(crate) fn perm_answer(&self, caller: &str, params: PermAnswerParams) -> Answer {
        self.may_answer(caller)?;
        self.check(caller, &Permission::PermManage(params.scope), &Target::None)?;
        let widen = params.granted && params.parent == Some(true);
        let waiting = {
            let mut prompts = self.prompts();
            let id = params.prompt_id;
            let Some(waiting) = prompts.waiting.remove(&id) else {
                let missing = format!("no prompt {id} is waiting");
                return Err(error(ErrorCode::NotFound, missing));
            };
            if widen && waiting.data.parent.is_none() {
                // The prompt keeps waiting for an answer it can take.
                prompts.waiting.insert(id.clone(), waiting);
                let none = format!("prompt {id} offers no parent");
                return Err(error(ErrorCode::InvalidParams, none));
            }
            if !params.granted && waiting.data.review.is_none() {
                prompts
                    .policy
                    .refuse(&waiting.data.caller, &waiting.data.permission);
            }
            waiting
        };
        self.settled(PendingKind::Prompt, &waiting.data.prompt_id);
        if waiting.data.review.is_some() {
            self.review_answered(&waiting.data.caller, params.granted);
            waiting.tell(&Outcome::Reviewed(params.granted));
            return json(PermAnswerResult {});
        }
        if !params.granted {
            waiting.tell(&Outcome::Refused);
            return json(PermAnswerResult {});
        }
        let duration = params.duration.unwrap_or(waiting.data.duration);
        let permission = match (widen, &waiting.data.parent) {
            (true, Some(parent)) => parent.clone(),
            _ => waiting.data.permission.clone(),
        };
        let mut shared: Option<Grant> = None;
        for reply in &waiting.replies {
            let grant = match &shared {
                Some(grant) if duration != GrantDuration::Once => grant.clone(),
                _ => self.grant_for(&waiting.data.caller, permission.clone(), duration),
            };
            shared = Some(grant.clone());
            let _ = reply.send(Outcome::Granted(grant));
        }
        json(PermAnswerResult {})
    }

    /// Whether the person refused `caller` exactly `permission` earlier in the session.
    pub(crate) fn refused_earlier(&self, caller: &str, permission: &Permission) -> bool {
        self.prompts().policy.refused_earlier(caller, permission)
    }

    /// `caller` was granted `permission`: the refusals it covers are forgotten.
    pub(crate) fn forget_refusals(&self, caller: &str, permission: &Permission) {
        self.prompts().policy.granted(caller, permission);
    }

    /// `caller` unloaded: its waiting requests end `cancelled` and their prompts are gone.
    pub(crate) fn withdraw_prompts(&self, caller: &str) {
        let mut gone = Vec::new();
        self.prompts().waiting.retain(|id, waiting| {
            if waiting.data.caller != caller {
                return true;
            }
            waiting.tell(&Outcome::Withdrawn);
            gone.push(id.clone());
            false
        });
        for id in gone {
            self.settled(PendingKind::Prompt, &id);
        }
    }

    /// The prompts waiting for the person, oldest first, as their perm.prompt said them.
    pub(crate) fn waiting_prompts(&self) -> Vec<PermPromptData> {
        let prompts = self.prompts();
        let mut waiting: Vec<&Waiting> = prompts.waiting.values().collect();
        waiting.sort_by_key(|w| w.seq);
        waiting.into_iter().map(|w| w.data.clone()).collect()
    }

    /// With no perm:manage holder left, the Prompter decides every waiting prompt and approval, so no
    /// call hangs.
    pub(crate) fn settle_unheard(&self) {
        self.settle_approvals();
        let mut prompts = self.prompts();
        if prompts.waiting.is_empty() || !self.holders(&perm_manage()).is_empty() {
            return;
        }
        for (_, waiting) in std::mem::take(&mut prompts.waiting) {
            waiting.tell(&Outcome::Unheard);
        }
    }

    fn prompts(&self) -> MutexGuard<'_, Prompts> {
        self.prompts
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}
