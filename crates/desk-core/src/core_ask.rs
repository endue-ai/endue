//! brain.ask (ADR 0059): one question, answered through a tool. Each ask opens a session of its own,
//! acquires its own lease, offers the caller's tool with toolChoice naming it, and takes the tool
//! call's arguments as the answer: they reach the caller as `structured` on the completed brain.turn
//! when they match the tool's schema. The core never runs the tool, releases the lease once the turn
//! ends, and never touches the desk's conversation (conversation.rs). Every event of an ask is
//! addressed to its caller only. An ask its brain cannot answer goes to the next one in the desk's order
//! (ADR 0405). With none, it says what brain.say says and as soon (`Outage`, ADR 0902): what would fix
//! the brain chosen at once, or offline while it waits, resuming on reconnection and giving up after as
//! long.

use std::mem;
use std::sync::Arc;
use std::thread;

use desk_brain::{
    BrainFailure, ClientInfo, ContentPart, CreateSessionRequest, LeaseAcquireRequest,
    NamedToolChoice, ToolChoice, ToolDefinition, TurnEvent, TurnRequest, UserMessage,
};
use desk_bridge::{
    BrainAskParams, BrainAskResult, BrainAskTool, BrainTurnData, BrainTurnEvent, BrainTurnKind,
    BrainTurnReason, BridgeError, BridgeEvent, ErrorCode, Permission,
};
use serde_json::{Map, Value};

use crate::conversation::{
    Conversation, FAILED_LINE, Fallback, Next, OFFLINE_LINE, Outage, Stood, localized,
};
use crate::eris_lines::limit_message;
use crate::handler::{Answer, Core, error, json};
use crate::language::Language;
use crate::manifest::schema_registry;
use crate::perm::Target;

impl Core {
    pub(crate) fn brain_ask(&self, caller: &str, params: BrainAskParams) -> Answer {
        self.check(caller, &Permission::BrainAsk(params.scope), &Target::None)?;
        let picked = self.talking().ok_or_else(|| {
            error(
                ErrorCode::Unsupported,
                "no brain is configured for this desk".to_owned(),
            )
        })?;
        let conversation = picked.conversation;
        let prompt = params.prompt.trim();
        if prompt.is_empty() {
            return Err(error(
                ErrorCode::InvalidParams,
                "brain.ask needs a prompt".to_owned(),
            ));
        }
        let schema = compile(&params.tool.schema)?;
        let ask = Ask {
            conversation: Arc::clone(&conversation),
            fallback: picked.fallback,
            caller: caller.to_owned(),
            language: self.eris_language(),
            turn: conversation.next_ask(),
            prompt: prompt.to_owned(),
            tool: params.tool,
            schema,
        };
        let turn = ask.turn.clone();
        let (events, to) = (conversation.events().clone(), vec![caller.to_owned()]);
        let spawned = thread::Builder::new()
            .name("desk-brain-ask".to_owned())
            .spawn(move || ask.run());
        if spawned.is_err() {
            let line = localized(FAILED_LINE, self.eris_language());
            let data = turn_data(&turn, BrainTurnKind::Error, Some(line), None);
            events.publish_to(to, brain_turn(data));
        }
        json(BrainAskResult { turn_id: turn })
    }
}

/// The tool's schema, compiled against the desk's own specs: a JSON Schema whose type is object.
/// Nothing is fetched: a `$ref` outside the specs does not compile.
fn compile(schema: &Map<String, Value>) -> Result<jsonschema::Validator, BridgeError> {
    if schema.get("type").and_then(Value::as_str) != Some("object") {
        return Err(error(
            ErrorCode::InvalidParams,
            "tool.schema must describe an object (\"type\": \"object\")".to_owned(),
        ));
    }
    jsonschema::options()
        .with_registry(schema_registry())
        .should_validate_formats(false)
        .build(&Value::Object(schema.clone()))
        .map_err(|e| error(ErrorCode::InvalidParams, format!("tool.schema: {e}")))
}

struct Ask {
    conversation: Arc<Conversation>,
    /// The brains after the conversation's (ADR 0405).
    fallback: Option<Fallback>,
    caller: String,
    /// The desk's language, for what the desk itself says of an ask that fails.
    language: Option<Language>,
    turn: String,
    prompt: String,
    tool: BrainAskTool,
    schema: jsonschema::Validator,
}

/// Why an attempt at an ask stopped.
enum Stop {
    Unreachable(BrainFailure),
    Failed(Option<BrainFailure>),
}

impl Ask {
    fn run(self) {
        let options = self.conversation.options();
        let mut sink = Sink::new(&self);
        let (mut chain, mut outage) = (self.fallback.clone(), None);
        loop {
            let Some(why) = self.ask(&self.conversation, &mut sink, false) else {
                return;
            };
            let outage = outage.get_or_insert_with(|| Outage::new(options));
            let soon = match &mut chain {
                Some(chain) => match chain.ask(|_, to| self.ask(to, &mut sink, true)) {
                    Stood::In => return,
                    Stood::Down { soon } => soon,
                },
                None => false,
            };
            match outage.next(options, &why, soon) {
                Next::End(line, reason) => {
                    (self.conversation).log_ask_failure(&self.turn, reason, why);
                    let line = localized(line, self.language);
                    return sink.publish_why(BrainTurnKind::Error, line, reason);
                }
                Next::Wait(wait) => {
                    if !mem::replace(&mut sink.offline, true) {
                        let line = localized(OFFLINE_LINE, self.language);
                        let reason = BrainTurnReason::NoBrain;
                        sink.publish_why(BrainTurnKind::Offline, line, reason);
                    }
                    thread::sleep(wait);
                }
            }
        }
    }

    /// Ask the brain of `conversation`: why it could not answer, or `None` once the ask is over. One
    /// standing in leaves the ask to the brain chosen however it failed, but for a limit, whose own
    /// words say when it is over.
    fn ask(
        &self,
        conversation: &Conversation,
        sink: &mut Sink<'_>,
        stands_in: bool,
    ) -> Option<BrainFailure> {
        let failure = match self.attempt(conversation, sink) {
            Ok(()) => return None,
            Err(Stop::Unreachable(why)) => return Some(why),
            Err(Stop::Failed(failure)) => failure,
        };
        let limit = failure.as_ref().and_then(limit_message).map(str::to_owned);
        if stands_in && limit.is_none() {
            let ended = || BrainFailure::Protocol("the ask ended without an answer".to_owned());
            return Some(failure.unwrap_or_else(ended));
        }
        let reason = BrainTurnReason::Failed;
        if let Some(failure) = failure {
            // The brain that was asked: after a fallback, not the first.
            conversation.log_ask_failure(&self.turn, reason, failure);
        }
        let line = localized(FAILED_LINE, self.language);
        sink.publish_why(
            BrainTurnKind::Error,
            limit.as_deref().unwrap_or(line),
            reason,
        );
        None
    }

    /// One try: a new session and lease, the turn, then the lease back whatever the turn did.
    fn attempt(&self, conversation: &Conversation, sink: &mut Sink<'_>) -> Result<(), Stop> {
        let brain = conversation.brain();
        let request = CreateSessionRequest {
            title: Some(format!("brain.ask: {}", self.tool.name)),
            client: ClientInfo {
                name: "endue".to_owned(),
                version: env!("CARGO_PKG_VERSION").to_owned(),
            },
        };
        let session = brain.create_session(&request).map_err(stop)?;
        let acquire = LeaseAcquireRequest {
            holder: conversation.holder().clone(),
            ttl_seconds: conversation.options().ttl_seconds,
            takeover: None,
        };
        let lease = brain.acquire_lease(&session.id, &acquire).map_err(stop)?;
        let request = self.request(lease.lease_id.clone());
        let turn = brain.create_turn(&session.id, &request, &mut |event| sink.on(event));
        // A brain that cannot be reached now lets the lease run out instead.
        let _ = brain.release_lease(&session.id, &lease.lease_id);
        turn.map_err(stop)?;
        sink.finish(&self.schema)
    }

    /// The prompt as the person's message, with the caller's tool offered and named.
    fn request(&self, lease_id: String) -> TurnRequest {
        let tool = ToolDefinition {
            name: self.tool.name.clone(),
            description: self.tool.description.clone(),
            schema: self.tool.schema.clone(),
        };
        let choice = NamedToolChoice {
            r#type: Default::default(),
            name: self.tool.name.clone(),
        };
        TurnRequest {
            lease_id,
            message: UserMessage {
                role: Default::default(),
                content: vec![ContentPart::text(self.prompt.clone())],
            },
            tools: Some(vec![tool]),
            tool_choice: Some(ToolChoice::NamedTool(choice)),
            context: None,
            parallel_tool_calls: None,
        }
    }
}

fn stop(failure: BrainFailure) -> Stop {
    match failure {
        BrainFailure::Unreachable(_) => Stop::Unreachable(failure),
        other => Stop::Failed(Some(other)),
    }
}

fn turn_data(
    turn: &str,
    kind: BrainTurnKind,
    text: Option<&str>,
    structured: Option<Map<String, Value>>,
) -> BrainTurnData {
    BrainTurnData {
        turn_id: turn.to_owned(),
        kind,
        text: text.map(str::to_owned),
        structured,
        tool: None,
        reason: None,
    }
}

fn brain_turn(data: BrainTurnData) -> BridgeEvent {
    BridgeEvent::BrainTurn(BrainTurnEvent {
        event: Default::default(),
        data,
    })
}

/// Turns one ask's stream into brain.turn events for its caller, keeping the tool's arguments.
struct Sink<'a> {
    ask: &'a Ask,
    offline: bool,
    arguments: Option<Map<String, Value>>,
    completed: bool,
    failed: bool,
}

impl<'a> Sink<'a> {
    fn new(ask: &'a Ask) -> Self {
        Self {
            ask,
            offline: false,
            arguments: None,
            completed: false,
            failed: false,
        }
    }

    fn publish(
        &self,
        kind: BrainTurnKind,
        text: Option<&str>,
        structured: Option<Map<String, Value>>,
    ) {
        self.send(turn_data(&self.ask.turn, kind, text, structured));
    }

    /// `text`, and why the ask waits or ended.
    fn publish_why(&self, kind: BrainTurnKind, text: &str, reason: BrainTurnReason) {
        let mut data = turn_data(&self.ask.turn, kind, Some(text), None);
        data.reason = Some(reason);
        self.send(data);
    }

    fn send(&self, data: BrainTurnData) {
        let to = vec![self.ask.caller.clone()];
        self.ask
            .conversation
            .events()
            .publish_to(to, brain_turn(data));
    }

    /// The brain answered: an ask that was waiting offline is back online.
    fn reached(&mut self) {
        if mem::take(&mut self.offline) {
            self.publish(BrainTurnKind::Online, None, None);
        }
    }

    fn on(&mut self, event: TurnEvent) {
        self.reached();
        match event {
            TurnEvent::TurnStarted(_) => {
                (self.arguments, self.completed, self.failed) = (None, false, false);
                self.publish(BrainTurnKind::Started, None, None);
            }
            TurnEvent::TextDelta(delta) => {
                self.publish(BrainTurnKind::Delta, Some(&delta.text), None);
            }
            // The first call of the caller's tool is the answer; the core runs nothing.
            TurnEvent::ToolCall(call) if call.call.name == self.ask.tool.name => {
                self.arguments.get_or_insert(call.call.arguments);
            }
            TurnEvent::ToolCall(_) => {}
            // Whatever the stop reason, tool_call included: an ask's turn ends here.
            TurnEvent::TurnCompleted(_) => self.completed = true,
            TurnEvent::TurnError(_) => self.failed = true,
        }
    }

    /// completed, with the arguments when they match the tool's schema.
    fn finish(&mut self, schema: &jsonschema::Validator) -> Result<(), Stop> {
        if self.failed || !self.completed {
            return Err(Stop::Failed(None));
        }
        let structured = self
            .arguments
            .take()
            .filter(|arguments| schema.is_valid(&Value::Object(arguments.clone())));
        self.publish(BrainTurnKind::Completed, None, structured);
        Ok(())
    }
}
