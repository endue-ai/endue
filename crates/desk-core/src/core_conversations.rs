//! The conversations side of `Core` (ADR 0506): `brain.conversations.list`, `get`, `resume`, `new`,
//! `delete` and `export` under `brain:converse`, the index items that let the palette and Knowledge
//! find conversations (`record` items of the agent-session schema, agent `eris`, under
//! `desk.conversations`), and "Forget everything" reaching them.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use desk_bridge::{
    AgentProgram, AgentSessionFields, BrainConversationFormat, BrainConversationLineKind as Kind,
    BrainConversationsDeleteParams, BrainConversationsDeleteResult, BrainConversationsExportParams,
    BrainConversationsExportResult, BrainConversationsGetParams, BrainConversationsGetResult,
    BrainConversationsListParams, BrainConversationsListResult, BrainConversationsNewParams,
    BrainConversationsNewResult, BrainConversationsResumeParams, BrainConversationsResumeResult,
    BrainConversePermission, ErrorCode, Item, ItemSource, Permission, RecordItem, RecordItemKind,
};
use desk_index::ItemIndex;

use crate::conversations::{Conversations, clip};
use crate::conversations_turn::{lock, now};
use crate::handler::{Answer, Core, error, json};
use crate::perm::Target;

/// The source conversations are indexed under.
pub(crate) const CONNECTOR: &str = "desk.conversations";
const INSTANCE: &str = "default";
/// The Eris app owns the retention setting.
const OWNER: &str = "endue.eris";
const KEEP_DAYS: &str = "conversations.keep-days";
/// A list's page when none is asked for.
const PAGE: u64 = 50;
/// The longest body an index item keeps, in characters.
const BODY: usize = 16_000;

impl Core {
    /// Keep conversations in `dir` (`conversations/` in the data folder). Without it they last as
    /// long as the core.
    pub fn with_conversations_dir(self, dir: PathBuf) -> Self {
        let index = dir.join(crate::conversations::INDEX);
        self.screen_state_in_folder(&index, crate::conversations::readable);
        let mut store = Conversations::open(dir);
        store.end_cut_turn();
        *lock(&self.conversations) = store;
        self
    }

    pub(crate) fn conversations_store(&self) -> Arc<Mutex<Conversations>> {
        Arc::clone(&self.conversations)
    }

    /// How many days conversations are kept; 0 keeps them until deleted.
    pub(crate) fn conversations_keep_days(&self) -> u64 {
        self.setting_in_force(OWNER, KEEP_DAYS)
            .and_then(|value| value.as_u64())
            .unwrap_or(0)
    }

    fn conversing(
        &self,
        caller: &str,
        scope: BrainConversePermission,
    ) -> Result<(), desk_bridge::BridgeError> {
        self.check(caller, &Permission::BrainConverse(scope), &Target::None)
    }

    pub(crate) fn conversations_list(
        &self,
        caller: &str,
        p: BrainConversationsListParams,
    ) -> Answer {
        self.conversing(caller, p.scope)?;
        let removed = lock(&self.conversations).prune(self.conversations_keep_days(), now());
        self.unindex_conversations(&removed);
        let store = lock(&self.conversations);
        let found = store.list(p.query.as_deref());
        let (offset, limit) = (p.offset.unwrap_or(0), p.limit.unwrap_or(PAGE));
        let fit = |n: u64| usize::try_from(n).unwrap_or(usize::MAX);
        let page = found.iter().skip(fit(offset)).take(fit(limit));
        let conversations = page.map(|(e, m)| store.described(e, m.clone())).collect();
        let end = offset.saturating_add(limit);
        let next = (fit(end) < found.len()).then_some(end);
        json(BrainConversationsListResult {
            conversations,
            next,
        })
    }

    pub(crate) fn conversations_get(&self, caller: &str, p: BrainConversationsGetParams) -> Answer {
        self.conversing(caller, p.scope)?;
        let store = lock(&self.conversations);
        let entry = store
            .entry(&p.conversation_id)
            .ok_or_else(|| missing(&p.conversation_id))?;
        let conversation = store.described(entry, None);
        let lines = store.lines(&p.conversation_id).unwrap_or_default();
        json(BrainConversationsGetResult {
            conversation,
            lines,
        })
    }

    /// Go on in a conversation: its brain session when the chosen brain is the one that held it and
    /// still has it; otherwise a new session whose first turn carries the summary.
    pub(crate) fn conversations_resume(
        &self,
        caller: &str,
        p: BrainConversationsResumeParams,
    ) -> Answer {
        self.conversing(caller, p.scope)?;
        let id = p.conversation_id;
        let entry = lock(&self.conversations)
            .entry(&id)
            .cloned()
            .ok_or_else(|| missing(&id))?;
        let picked = self.talking();
        let continued = match (&picked, &entry.session) {
            (Some(picked), Some(session)) if picked.chosen == entry.session_brain => {
                picked.conversation.open(session).is_ok()
            }
            _ => false,
        };
        if !continued && let Some(picked) = &picked {
            picked.conversation.fresh();
        }
        let conversation = {
            let mut store = lock(&self.conversations);
            store.make_current(&id);
            store.primer = if continued { None } else { store.summary(&id) };
            store.described(&entry, None)
        };
        self.tell_folder();
        json(BrainConversationsResumeResult {
            conversation,
            continued,
        })
    }

    pub(crate) fn conversations_new(&self, caller: &str, p: BrainConversationsNewParams) -> Answer {
        self.conversing(caller, p.scope)?;
        if let Some(picked) = self.talking() {
            picked.conversation.fresh();
        }
        let conversation = {
            let mut store = lock(&self.conversations);
            let entry = store.start(now());
            store.described(&entry, None)
        };
        self.tell_folder();
        json(BrainConversationsNewResult { conversation })
    }

    pub(crate) fn conversations_delete(
        &self,
        caller: &str,
        p: BrainConversationsDeleteParams,
    ) -> Answer {
        self.conversing(caller, p.scope)?;
        self.leave_folder(&p.conversation_id, None);
        if !lock(&self.conversations).delete(&p.conversation_id) {
            return Err(missing(&p.conversation_id));
        }
        let gone = [p.conversation_id];
        self.work.forget_answers(&gone);
        self.unindex_conversations(&gone);
        self.tell_folder();
        json(BrainConversationsDeleteResult {})
    }

    pub(crate) fn conversations_export(
        &self,
        caller: &str,
        p: BrainConversationsExportParams,
    ) -> Answer {
        self.conversing(caller, p.scope)?;
        let store = lock(&self.conversations);
        let id = &p.conversation_id;
        let entry = store.entry(id).ok_or_else(|| missing(id))?;
        let lines = store.lines(id).unwrap_or_default();
        let (text, ext) = match p.format {
            BrainConversationFormat::Json => {
                let all = serde_json::json!({ "conversation": store.described(entry, None),
                    "lines": lines });
                (
                    serde_json::to_string_pretty(&all).unwrap_or_default(),
                    "json",
                )
            }
            BrainConversationFormat::Markdown => (markdown(&entry.title, &lines), "md"),
        };
        let file_name = format!("{id}.{ext}");
        json(BrainConversationsExportResult { text, file_name })
    }

    /// Every conversation goes, with its index items: "Forget everything" (ADR 0506).
    pub(crate) fn forget_conversations(&self) {
        let working = lock(&self.conversations).working();
        for id in &working {
            self.leave_folder(id, None);
        }
        let removed = lock(&self.conversations).clear();
        self.work.forget_answers(&removed);
        self.unindex_conversations(&removed);
        self.tell_folder();
    }

    fn unindex_conversations(&self, ids: &[String]) {
        if let Some(index) = &self.index {
            unindex(index.as_ref(), ids);
        }
    }
}

pub(crate) fn source() -> ItemSource {
    ItemSource {
        connector: CONNECTOR.to_owned(),
        instance: INSTANCE.to_owned(),
    }
}

pub(crate) fn unindex(index: &dyn ItemIndex, ids: &[String]) {
    if !ids.is_empty() {
        let ids: Vec<String> = ids.iter().map(|id| format!("eris:{id}")).collect();
        let _ = index.remove(&source(), &ids);
    }
}

/// The index item of conversation `id`: what was said, newest kept when it is long.
pub(crate) fn item(store: &Conversations, id: &str) -> Option<Item> {
    let entry = store.entry(id)?;
    let lines = store.lines(id)?;
    let said: Vec<String> = lines
        .iter()
        .filter(|l| matches!(l.kind, Kind::Person | Kind::Eris))
        .filter_map(|l| l.text.clone())
        .collect();
    let body = said.join("\n\n");
    let start = body.chars().count().saturating_sub(BODY);
    let body: String = body.chars().skip(start).collect();
    let file = store.file(id).map(|f| f.display().to_string());
    let fields = AgentSessionFields {
        agent: AgentProgram::Eris,
        session_id: id.to_owned(),
        parent: None,
        subagent: false,
        file: file.clone().unwrap_or_else(|| id.to_owned()),
        cwd: None,
        repo: None,
        branch: None,
        model: None,
        started_at: Some(entry.started_at.clone()),
        ended_at: Some(entry.updated_at.clone()),
        turns: entry.turns,
        tool_calls: Some(entry.steps),
        tools: (!entry.tools.is_empty()).then(|| entry.tools.clone()),
        mcp: None,
        skills: None,
        domains: None,
        links: Vec::new(),
    };
    let fields = match serde_json::to_value(fields) {
        Ok(serde_json::Value::Object(map)) => map,
        _ => serde_json::Map::new(),
    };
    let title = if entry.title.is_empty() {
        "Conversation with Eris".to_owned()
    } else {
        entry.title.clone()
    };
    Some(Item::Record(RecordItem {
        id: format!("eris:{id}"),
        source: source(),
        kind: RecordItemKind::Record,
        title: clip(&title, 200),
        updated_at: entry.updated_at.clone(),
        created_at: Some(entry.started_at.clone()),
        deep_link: None,
        body: (!body.is_empty()).then_some(body),
        raw: None,
        schema: desk_sessions::SCHEMA.to_owned(),
        fields,
    }))
}

fn markdown(title: &str, lines: &[desk_bridge::BrainConversationLine]) -> String {
    let mut out = format!(
        "# {}\n",
        if title.is_empty() {
            "Conversation with Eris"
        } else {
            title
        }
    );
    for line in lines {
        let text = line.text.as_deref().unwrap_or_default();
        let said = match line.kind {
            Kind::Person => format!("**You** ({}): {text}", line.at),
            Kind::Eris => format!("**Eris** ({}): {text}", line.at),
            Kind::Error => format!("**Eris could not answer** ({}): {text}", line.at),
            Kind::Step => {
                let what = line
                    .title
                    .clone()
                    .or_else(|| line.command.clone())
                    .unwrap_or_default();
                let how = if line.ok == Some(false) {
                    "failed"
                } else {
                    "done"
                };
                format!("- {what}: {how}")
            }
        };
        out.push('\n');
        out.push_str(&said);
        out.push('\n');
    }
    out
}

fn missing(id: &str) -> desk_bridge::BridgeError {
    error(ErrorCode::NotFound, format!("no conversation {id}"))
}
