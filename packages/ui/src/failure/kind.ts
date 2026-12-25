/**
 * What kind of failure an error is, so a page can say why and what to do in the person's words
 * (docs/design/errors.md). The bridge's code says it first. Where there is none, or it only says that
 * reading or running failed, the text the system or a server wrote does. Nothing known is `other`:
 * the page still says what happened, and the error's own words stay behind Details.
 */
export type FailureKind =
  | "denied"
  | "forbidden"
  | "signedOut"
  | "offline"
  | "refused"
  | "timeout"
  | "notFound"
  | "exists"
  | "conflict"
  | "full"
  | "locked"
  | "inUse"
  | "io"
  | "busy"
  | "server"
  | "invalid"
  | "unsupported"
  | "noApp"
  | "cancelled"
  | "other";

/** The bridge's error codes (specs/bridge/v0/bridge.schema.json, ErrorCode), and the SDK's. */
const CODES: Record<string, FailureKind> = {
  permission_denied: "denied",
  forbidden: "forbidden",
  signed_out: "signedOut",
  offline: "offline",
  timeout: "timeout",
  not_found: "notFound",
  already_exists: "exists",
  io_error: "io",
  unsupported: "unsupported",
  invalid_params: "invalid",
  invalid_value: "invalid",
  cancelled: "cancelled",
  internal: "other",
  // The SDK's own, for a command that no app answers.
  unknown_command: "noApp",
};

/** What the bridge puts before an error's words: "method: code: ". Many pages leave it out. */
export const BRIDGE = /^([\w.-]+): ([a-z_]+): /;

/**
 * The calls that endue's own service answers. A read that fails there is the service's trouble, not
 * the disk's, and what is "already" there is a state, not a name.
 */
const SERVICE = /^(?:studio|account\.settings)\./;
const OF_SERVICE: Partial<Record<FailureKind, FailureKind>> = { io: "server", exists: "conflict" };

/** What a system's or a program's own text gives away, the most telling first. */
const TEXTS: ReadonlyArray<readonly [RegExp, FailureKind]> = [
  [/\bENOSPC\b|no space left on/i, "full"],
  // Not SSH's "Permission denied (publickey)": that is a key, no file, and its own words say it.
  [/\bE(?:ACCES|PERM)\b|permission denied(?! \([a-z-]+[,)])|operation not permitted/i, "locked"],
  // Also the lock that one git leaves for the next: "Unable to create '….lock': File exists".
  [
    /\b(?:EBUSY|ETXTBSY|EADDRINUSE|SQLITE_(?:BUSY|LOCKED))\b|(?:resource|device|text file) (?:is )?busy|address already in use|database (?:table )?is locked|\.lock['"]?: file exists/i,
    "inUse",
  ],
  [/\bENOENT\b|no such file/i, "notFound"],
  [/\bEEXIST\b|file exists/i, "exists"],
  // The last three also as a browser's engine says them: net::ERR_NAME_NOT_RESOLVED, say.
  [/\bECONNREFUSED\b|connection[ _]refused|could not connect to the server/i, "refused"],
  [/\bETIMEDOUT\b|timed[ _]out|did not (?:answer|respond)/i, "timeout"],
  [
    /\b(?:ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNRESET)\b|\bERR_(?:NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|NETWORK_CHANGED|ADDRESS_UNREACHABLE)\b/i,
    "offline",
  ],
  [
    /failed to (?:fetch|lookup address)|could not resolve host|hostname could not be found|nodename nor servname|name or service not known|name resolution|no route to host|network is (?:down|unreachable)|connection[ _]reset|connection was lost|appears to be offline/i,
    "offline",
  ],
];

/** What an HTTP status says of a request that failed. */
function ofStatus(status: number): FailureKind | undefined {
  if (status === 401) return "signedOut";
  if (status === 403) return "forbidden";
  if (status === 404 || status === 410) return "notFound";
  if (status === 408 || status === 504) return "timeout";
  if (status === 409) return "conflict";
  if (status === 429) return "busy";
  if (status === 400 || status === 422) return "invalid";
  return status >= 500 && status < 600 ? "server" : undefined;
}

const field = (error: unknown, name: string): unknown =>
  typeof error === "object" && error !== null
    ? (error as Record<string, unknown>)[name]
    : undefined;

/** What `error` or, when an app made it of another one (`{ cause }`), that one says of `name`. */
const told = (error: unknown, name: string): unknown =>
  field(error, name) ?? field(field(error, "cause"), name);

/**
 * The bridge's method and code in a text a page kept of its error, without the error itself. An
 * app's command that failed on a call of its own answers with both, one after the other:
 * "mail.send: failed: net.fetch: offline: …".
 */
function bridged(error: unknown): { method?: string; code?: string } {
  let text = failureText(error);
  for (;;) {
    const [prefix = "", method = "", code = ""] = BRIDGE.exec(text) ?? [];
    if (Object.hasOwn(CODES, code)) return { method, code };
    if (code !== "failed") return {};
    text = text.slice(prefix.length);
  }
}

/** The error's code as it came, or "". */
export function failureCode(error: unknown): string {
  const code = told(error, "code") ?? told(error, "status") ?? bridged(error).code;
  return typeof code === "string" || typeof code === "number" ? String(code) : "";
}

/** What kind of failure `error` is. */
export function failureKind(error: unknown): FailureKind {
  const kept = bridged(error);
  const own = told(error, "code");
  const code = own === undefined || own === "failed" ? kept.code : own;
  const plain = typeof code === "string" && Object.hasOwn(CODES, code) ? CODES[code] : undefined;
  const served = SERVICE.test(String(told(error, "method") ?? kept.method));
  const known = (served && plain && OF_SERVICE[plain]) || plain;
  if (known && known !== "io" && known !== "other") return known;
  const status = Number(told(error, "status"));
  const text = `${failureCode(error)} ${failureText(error)}`;
  return (
    ofStatus(status) ??
    TEXTS.find(([pattern]) => pattern.test(text))?.[1] ??
    ofStatus(Number(/\b(?:HTTP(?: status)?|answered) (\d{3})\b/i.exec(text)?.[1])) ??
    known ??
    "other"
  );
}

/** The names of errors that the page's own code or the browser throws. */
const THROWN =
  /^(?:Type|Range|Reference|Syntax|Eval|URI|Aggregate|Abort|NotAllowed|NotSupported|NotReadable|NotFound|InvalidState|DataClone|QuotaExceeded|Security|Network|Encoding|Operation)Error$/;
/** What such an error reads like when only its text is left, and what a program writes for its log. */
const LOGGED: readonly RegExp[] = [
  /^(?:Uncaught )?(?:[A-Z]\w*)?(?:Error|Exception)\b/,
  /^(?:error|fatal|panic)\b[^:]*: /i,
  /^Cannot (?:read|set) propert|\bis not (?:a function|defined|iterable|an object)\b/,
  // A code, a value or a page instead of words.
  /^[[{<]|^[\x21-\x7e]*$/,
];

/** Whether `error` was written for a log, by the page's own code, the bridge or another program. */
export function isRaw(error: unknown): boolean {
  if (THROWN.test(String(field(error, "name") ?? "")) || bridged(error).code) return true;
  const text = failureText(error).trim();
  return LOGGED.some((pattern) => pattern.test(text));
}

/** What `error` says itself, whatever it is. */
export function failureText(error: unknown): string {
  if (typeof error === "string") return error;
  const message = field(error, "message");
  if (typeof message === "string" && message !== "") return message;
  if (error === undefined || error === null) return "";
  if (error instanceof Error) return error.name;
  const text = typeof error === "object" ? (JSON.stringify(error) ?? "") : String(error);
  return text === "{}" ? "" : text;
}

/** What `error` says itself, without the bridge's method and code before it. */
export function ownText(error: unknown): string {
  const text = failureText(error);
  const [prefix = "", , code = ""] = BRIDGE.exec(text) ?? [];
  return Object.hasOwn(CODES, code) ? text.slice(prefix.length) : text;
}

/** A person's own folder at the start of a path, on each system. */
const HOME = /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)[^/\\\s"'`:]+/g;
/** A secret after its name, or an authorization header's. */
const SECRET =
  /\b(authorization:\s*(?:bearer|basic)|bearer|(?:access[_-]?|refresh[_-]?|auth[_-]?)?token|api[_-]?key|password|passwd|secret)(["']?\s*[:=]\s*["']?|\s+)([^\s"'&,;]{6,})/gi;

/**
 * An error's own text as Details shows it, for a person to read and to pass on: without the folder
 * that names them and without what follows the name of a secret.
 */
export function shareable(text: string): string {
  return text.replace(HOME, "~").replace(SECRET, "$1$2…");
}
