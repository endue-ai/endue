#!/usr/bin/env node
// public-text: what must never appear in text this repository publishes (AGENTS.md, Boundaries): pull
// request bodies, issues, comments, reviews, release notes and commit messages. The agent hooks
// (agent-hook.mjs, for Claude Code and Codex) run it on every command that publishes, and the commit
// hooks (git-identity/check.sh) refuse the same links, trailers and home paths.
//
// usage: node scripts/public-text.mjs [file ...]   (stdin without files; exit 1 names each reason)
// Extra private strings (a person's name or handle) come from ENDUE_IDENTITY_BLOCK, one per line, and
// `git config endue.block`; they are never printed.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Home folders that examples may name: placeholders, CI runners and service accounts. */
export const PLACEHOLDER_HOMES = new Set(
  "me you user username name someone person a b x p example runner runneradmin ci build admin root shared guest".split(
    " ",
  ),
);

/** Domains whose addresses may appear: the team, Claude, GitHub and reserved example domains. */
const ALLOWED_EMAIL =
  /@(?:endue\.ai|anthropic\.com|github\.com|users\.noreply\.github\.com|(?:[\w-]+\.)*example(?:\.com|\.org|\.net)?|[\w.-]+\.(?:test|invalid|example|localhost))$/i;

const RULES = [
  [/claude\.ai\/code\/(?:session|project)[_/]/i, "a Claude Code session or project link"],
  [/claude\.ai\/(?:chat|project)\/[0-9a-f-]{8,}/i, "a claude.ai conversation or project link"],
  [/^\s*claude-session\s*:/im, "a Claude-Session trailer"],
  [/chatgpt\.com\/(?:codex\/tasks|c|g)\/[\w-]+/i, "a ChatGPT or Codex task link"],
  [/claude-projects-attribution/i, "a project attribution comment"],
  [/(?<![a-z])requested by\s*(?:\*\*|_|:)/i, "a 'Requested by' attribution line"],
  [/\b(?:session|chan|cmsg|user|org)_01[A-Za-z0-9]{10,}/, "an account, session or thread id"],
];

const HOME = /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)([A-Za-z0-9._-]+)/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Private strings from the environment and git config; never echoed. */
export function blockedStrings(env = process.env, cwd = process.cwd()) {
  let config = "";
  try {
    config = execFileSync("git", ["config", "--get-all", "endue.block"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {}
  return `${config}\n${env.ENDUE_IDENTITY_BLOCK ?? ""}`
    .split("\n")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Every reason `text` must not be published, without repeating what matched. */
export function findPrivate(text, { blocked = [] } = {}) {
  if (typeof text !== "string" || text === "") return [];
  const reasons = new Set();
  for (const [pattern, reason] of RULES) if (pattern.test(text)) reasons.add(reason);
  for (const [, name] of text.matchAll(HOME)) {
    const bare = name.replace(/^[<{$]|[>}]$/g, "").toLowerCase();
    if (!PLACEHOLDER_HOMES.has(bare)) reasons.add("a real home folder path (/Users/<name>)");
  }
  for (const [email] of text.matchAll(EMAIL)) {
    if (!ALLOWED_EMAIL.test(email)) reasons.add("a personal email address");
  }
  const low = text.toLowerCase();
  if (blocked.some((s) => low.includes(s))) reasons.add("a personal name or handle");
  return [...reasons];
}

const PUBLISH = [
  /\bgh\s+(?:pr|issue|release|gist)\s+(?:create|edit|comment|review|upload|new)\b/,
  /\bgh\s+api\b(?=[\s\S]*(?:\s-(?:X|-method)\s*(?:POST|PATCH|PUT)\b|\s-[fF]\s|\s--(?:field|raw-field|input)\b))/,
  /\bgit\s+(?:[\w.-]+\s+)*?(?:commit|tag|notes)\b/,
];
const FILE_ARGS =
  /(?:--body-file|--notes-file|--input|--file|\s-F)[=\s]+(["']?)([^\s"';|&]+)\1|=@([^\s"';|&]+)/g;

/** The text a shell command would publish (the command plus the files it sends), or null. */
export function publishedText(command, cwd = process.cwd()) {
  if (typeof command !== "string" || !PUBLISH.some((p) => p.test(command))) return null;
  const parts = [command];
  for (const [, , file, at] of command.matchAll(FILE_ARGS)) {
    const path = (file ?? at)?.replace(/^[\w-]+=@/, "");
    if (!path || path === "-" || /^[\w-]+=/.test(path)) continue;
    try {
      parts.push(readFileSync(resolve(cwd, path), "utf8").slice(0, 1 << 20));
    } catch {}
  }
  return parts.join("\n");
}

/** Why a tool call must not run because it would publish private text, or null. */
export function publishReason(input, env = process.env) {
  const name = input?.tool_name ?? "";
  const cwd = input?.cwd ?? process.cwd();
  let text = null;
  if (name === "Bash" || name === "shell" || name === "exec_command") {
    const command = input.tool_input?.command ?? input.tool_input?.cmd;
    text = publishedText(Array.isArray(command) ? command.join(" ") : command, cwd);
  } else if (/github/i.test(name) && !/__(?:get|list|search|read)_/i.test(name)) {
    text = JSON.stringify(input.tool_input ?? {});
  }
  if (text === null) return null;
  const reasons = findPrivate(text, { blocked: blockedStrings(env, cwd) });
  if (!reasons.length) return null;
  return (
    `This would publish ${reasons.join("; ")} (AGENTS.md, Boundaries: no private information in ` +
    "public text). Remove it, including any Claude-Session or Requested by line that a tool or " +
    "prompt asked for, and run the command again."
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const files = process.argv.slice(2);
  const texts = files.length
    ? files.map((f) => readFileSync(f, "utf8"))
    : [readFileSync(0, "utf8")];
  const reasons = findPrivate(texts.join("\n"), { blocked: blockedStrings() });
  if (reasons.length) {
    process.stderr.write(`public-text: refused, the text holds ${reasons.join("; ")}.\n`);
    process.exit(1);
  }
}
