// The app's saved conversations and optional native sources share a reader and a single composer.
import { reported, showError } from "@endue-ai/ui";
import { defineElements, mergeSessionRows, sessionKey } from "@endue-ai/ui/elements";
import { button } from "./dom.js";
import { wording } from "./fault.js";
import { language, t } from "./say.js";

const savedKey = (id) => sessionKey(id, "app");
function savedTurns(chat) {
  return (chat?.messages ?? []).flatMap((m) => {
    if (m.role === "user") return [{ id: m.id, role: "user", text: m.text }];
    // Older saved messages have an answer and a tool list but no interleaving information.
    const parts = Array.isArray(m.parts)
      ? m.parts.filter((p) => p && typeof p.text === "string" && typeof p.role === "string")
      : [];
    const turns = (
      parts.length
        ? parts
        : [...(m.tools ?? []).map((tool) => ({ role: "tool", name: tool.name, text: tool.detail }))]
    ).map((p, i) => ({ ...p, id: `${m.id}:${i}` }));
    if (m.text && !turns.some((turn) => turn.role === "assistant"))
      turns.push({ id: m.id, role: "assistant", text: m.text });
    if (m.error && !turns.some((turn) => turn.role === "failure" && turn.text === m.error))
      turns.push({ id: `${m.id}:error`, role: "failure", text: wording(m.error, m.fault) });
    return turns;
  });
}
export function createWorkspaceView(doc, act) {
  defineElements();
  const ws = doc.getElementById("workspace"),
    bar = doc.getElementById("chat-bar"),
    input = doc.getElementById("chat-input"),
    form = doc.getElementById("chat-form"),
    send = doc.getElementById("chat-send"),
    target = doc.getElementById("chat-target"),
    history = doc.querySelector("[data-native-history]"),
    unlisted = doc.getElementById("list-trouble"),
    unread = doc.getElementById("read-trouble");
  const drafts = new Map(),
    sending = new Set();
  let selected,
    native,
    model,
    key = "",
    timer;
  const submit = async () => {
    if (!selected || input.disabled) return;
    const to = key,
      id = selected.agent,
      text = input.value;
    if (native?.running || (!native && model.chat.running)) {
      await act(native ? "nativeStop" : "stopChat", native ? to : id);
      return;
    }
    if (!text.trim() || sending.has(to)) return;
    sending.add(to);
    try {
      const result = await (native ? act("nativeSend", to, text) : act("send", text, id));
      if (result && result.ending !== "failed") {
        if ((key === to || native?.draftFrom === to) && input.value === text) input.value = "";
        if (drafts.get(to) === text) drafts.delete(to);
      }
    } finally {
      sending.delete(to);
    }
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void submit();
  });
  send.addEventListener("click", () => void submit());
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void submit();
    }
  });
  history.addEventListener("click", () => void act("nativeHistory"));
  return {
    render(vm) {
      model = vm;
      const saved = vm.conversations,
        n = vm.native,
        chat = vm.chat;
      native = n.selected ? n : undefined;
      selected = n.selected ?? saved.find((r) => r.agent === chat.agent);
      const next = selected?.key ?? "";
      if (next !== key) {
        if (native?.draftFrom === key) drafts.delete(key);
        else {
          if (key) drafts.set(key, input.value);
          input.value = drafts.get(next) ?? "";
        }
        key = next;
      }
      const rows = mergeSessionRows([...n.rows, ...saved]);
      const busy = native ? n.running : chat.running;
      const ready = !!selected && (native ? selected.status !== "missing" : chat.ready);
      input.disabled = !ready;
      send.disabled = !ready;
      send.textContent = t(busy ? "act.stop" : "act.send");
      target.textContent = [
        selected?.agentName,
        t(vm.access === "read-only" ? "chat.readOnly" : "chat.allowEdits"),
      ]
        .filter(Boolean)
        .join(" · ");
      history.disabled = n.loading;
      history.textContent = t(
        n.loading ? "chat.historyReading" : n.enabled ? "chat.historyRefresh" : "chat.historyOpen",
      );
      const controls = [];
      if (native) {
        if (selected.nativeId && selected.sources.some((s) => s === "local" || s === "archive"))
          controls.push(
            button(doc, t("chat.import"), act, "nativeImport", [
              selected.sources.includes("archive") ? "archive" : "local",
            ]),
          );
        controls.push(button(doc, t("key.newConversation"), act, "nativeFresh"));
      } else if (chat.agent) {
        controls.push(
          button(
            doc,
            chat.model ? t("chat.model", { model: chat.model }) : t("chat.modelDefault"),
            act,
            "pickModel",
          ),
          button(doc, t("key.newConversation"), act, "newChat"),
        );
        const note = doc.createElement("small");
        note.className = "note";
        note.textContent = t(
          chat.resumes ? (chat.session ? "chat.goesOn" : "chat.opensOwn") : "chat.earlierTurns",
        );
        if (
          vm.access === "read-only" &&
          vm.agents.find((a) => a.id === chat.agent)?.guard === "none"
        )
          note.textContent += ` · ${t("chat.notEnforced")}`;
        controls.push(note);
      }
      bar.replaceChildren(...controls);
      showError(unlisted, n.problem ? { ...reported(n.problem), look: "compact" } : null);
      const failed = native && n.error;
      showError(
        unread,
        failed
          ? {
              title: t("chat.readFailed"),
              error: n.error,
              retry: () => void act("nativeRetry"),
              look: "compact",
            }
          : null,
      );
      ws.view = {
        lang: language(),
        rows,
        selected,
        turns: native ? n.turns : savedTurns(chat),
        listNotice: n.problem ? "" : undefined,
        notice: failed ? "" : native && n.reading ? t("chat.sessionReading") : undefined,
        older: native ? n.older : undefined,
        empty: t(ready ? "chat.empty" : "chat.unavailable"),
        onSelect: (row, source) => {
          if (source === "app" || !row.nativeId || row.key === savedKey(row.agent))
            void act("useAgent", row.agent);
          else {
            const original =
              source &&
              n.rows.find(
                (r) =>
                  r.nativeId === row.nativeId && r.agent === row.agent && r.sources[0] === source,
              );
            void act("nativeSelect", original || row);
          }
        },
        onQuery: (q) => {
          clearTimeout(timer);
          timer = setTimeout(() => void act("nativeSearch", q), 200);
        },
        pages: n.pages,
        onPage: (id) => void act("nativePage", id),
        onOlder: () => void act("nativeEarlier"),
        onPreview: async (row) => {
          if (row.key === savedKey(row.agent))
            return savedTurns(await act("savedPreview", row.agent));
          const turns = await act("nativePreview", row);
          if (!turns) throw Error(t("chat.readFailed"));
          return turns;
        },
      };
    },
    focus: () => input.focus(),
    key(action) {
      if (action === "focusComposer") {
        input.focus();
        return true;
      }
      if (native && action === "stopChat") {
        void act("nativeStop", key);
        return true;
      }
      if (native && action === "newChat") {
        void act("nativeFresh");
        return true;
      }
      if (native && action === "pickModel") return true;
      return false;
    },
  };
}
