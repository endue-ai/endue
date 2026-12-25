// The folder a conversation works in (Desk ADR 0892), as a turn or a tool's result tells the brain:
// checked as specs/brain/v0/openapi.yaml says, read and not used.

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const only = (v, keys) => Object.keys(v).every((key) => keys.includes(key));
const text = (v, most) => typeof v === "string" && v.length >= 1 && v.length <= most;
const optional = (v, check) => v === undefined || check(v);
const list = (most, check) => (v) => Array.isArray(v) && v.length <= most && v.every(check);

const instructions = (v) =>
  isObject(v) &&
  only(v, ["path", "text", "cut"]) &&
  text(v.path, 4096) &&
  text(v.text, 32_768) &&
  optional(v.cut, (cut) => typeof cut === "boolean");

const program = (v) =>
  isObject(v) &&
  only(v, ["id", "command", "minutes"]) &&
  text(v.id, 64) &&
  text(v.command, 2000) &&
  Number.isInteger(v.minutes) &&
  v.minutes >= 0;

/** Whether `v` is a WorkContext. */
export const workContext = (v) =>
  isObject(v) &&
  only(v, ["folder", "access", "confined", "branch", "instructions", "programs"]) &&
  text(v.folder, 4096) &&
  ["read", "edit"].includes(v.access) &&
  typeof v.confined === "boolean" &&
  optional(v.branch, (branch) => text(branch, 255)) &&
  optional(v.instructions, list(16, instructions)) &&
  optional(v.programs, list(8, program));
