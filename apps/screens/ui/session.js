// One look at another computer's screen: the net:connect grant asked for once when the app's
// grants do not cover the address, the socket opened (channel.js), noVNC's RFB drawing into `target`,
// the sign-in the other Mac asks for (a macOS user and password for Screen Sharing, or the VNC
// password), and the states it goes through. The RFB class is handed in, so tests drive a fake one.
import { scopeOf } from "./channel.js";
import { addressOf } from "./computers.js";
import { note } from "./words.js";

/** The sign-ins that send the password as it is: VeNCrypt's Plain (256), Tight's Unix logon (129). */
const CLEAR_TEXT = new Set([256, 129]);

/** Whether `host` is this computer, as an SSH tunnel's end is. */
const onThisComputer = (/** @type {string} */ host) =>
  ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host.toLowerCase());

/**
 * @typedef {import("./computers.js").Computer} Computer
 * @typedef {"connecting" | "signing-in" | "connected" | "ended"} Phase
 * @typedef {{ phase: Phase, detail: string, id?: string, params?: Record<string, string>, desktop?: string }} State
 * @typedef {{ types: string[], username?: string }} CredentialAsk
 * @typedef {{ username?: string, password?: string }} Credentials
 * @typedef {EventTarget & {
 *   scaleViewport: boolean, clipViewport: boolean, resizeSession: boolean, viewOnly: boolean,
 *   focusOnClick: boolean, showDotCursor: boolean, background: string,
 *   disconnect(): void, sendCredentials(credentials: Credentials): void, approveServer(): void,
 *   focus(): void,
 * }} Rfb
 * @typedef {new (target: Element, channel: unknown, options: object) => Rfb} RfbClass
 * @typedef {{
 *   bridge: { call(method: string, params: unknown): Promise<any> },
 *   onGrant?(grant: unknown): void,
 *   retryPermission?: boolean,
 *   sockets: { connect(target: { host: string, port: number }): Promise<{ close(): void }> },
 *   RFB: RfbClass,
 *   t: import("./words.js").Say,
 *   target: Element,
 *   computer: Computer,
 *   credentials(ask: CredentialAsk): Promise<Credentials | null>,
 *   trust(fingerprint: string): Promise<boolean>,
 *   onState(state: State): void,
 *   viewOnly?: boolean,
 *   fit?: boolean,
 * }} Options
 */

const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code ?? "error";

/**
 * Why a connection did not open: in English for the agent, with the id and values the page words it.
 * @param {unknown} error @param {Computer} c
 */
export function failureNote(error, c) {
  const where = addressOf(c);
  const reason = error instanceof Error ? error.message : String(error);
  switch (codeOf(error)) {
    case "permission_denied":
      return note("fail.denied", { where }, `Not allowed to connect to ${where}.`);
    case "timeout":
      return note(
        "fail.timeout",
        { where },
        `${where} did not answer. Is Screen Sharing on, and is the Mac awake?`,
      );
    case "io_error":
      return error instanceof Error
        ? note("fail.io", { where, reason }, `Could not reach ${where}: ${reason}.`)
        : note("fail.ioNone", { where }, `Could not reach ${where}: no answer.`);
    default:
      return note("fail.other", { where, reason }, `Could not connect to ${where}: ${reason}.`);
  }
}

/** Why a connection did not open, in English. @param {unknown} error @param {Computer} c */
export const failureText = (error, c) => failureNote(error, c).detail;

/** A key's SHA-256, as colon-separated hex pairs, for the person to compare. @param {Uint8Array} key */
export async function fingerprintOf(key) {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", /** @type {BufferSource} */ (key)),
  );
  return [...digest.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join(":");
}

/**
 * Open the socket, asking once for the grant when the app's grants do not cover the address.
 * @param {Options} options
 */
async function open(
  { bridge, sockets, computer, onGrant, retryPermission, t },
  /** @type {() => boolean} */ active,
) {
  const target = { host: computer.host, port: computer.port };
  try {
    return await sockets.connect(target);
  } catch (error) {
    if (codeOf(error) !== "permission_denied") throw error;
  }
  if (!active()) throw Object.assign(new Error("Session ended"), { code: "cancelled" });
  const asked = await bridge
    .call("perm.request", {
      permission: scopeOf(computer.host, computer.port),
      reason: t("perm.reason", { name: computer.name }),
      duration: "always",
      ...(retryPermission === false ? {} : { again: true }),
    })
    .catch(() => ({ granted: false }));
  if (!asked.granted) throw Object.assign(new Error("refused"), { code: "permission_denied" });
  onGrant?.(asked.grant);
  if (!active()) throw Object.assign(new Error("Session ended"), { code: "cancelled" });
  return sockets.connect(target);
}

/**
 * Start a session; it reports its states through `onState` until `ended`.
 * @param {Options} options
 */
export function startSession(options) {
  const { RFB, target, computer, onState } = options;
  /** @type {Rfb | null} */
  let rfb = null;
  let stopped = false;
  let viewOnly = options.viewOnly ?? false;
  let fit = options.fit ?? true;
  /** What the other Mac said when it refused the sign-in, for the end's words. */
  let refusal = "";
  let refused = false;
  /** @type {State} */
  let state = {
    phase: "connecting",
    ...note("state.connecting", { name: computer.name }, `Connecting to ${computer.name}…`),
  };
  const report = (/** @type {Partial<State> & { phase: Phase, detail: string }} */ next) => {
    if (state.phase === "ended") return;
    state = { ...state, ...next };
    onState(state);
  };
  const end = (/** @type {ReturnType<typeof note>} */ words) =>
    report({ phase: "ended", ...words });
  const gone = () =>
    note("state.disconnected", { name: computer.name }, `Disconnected from ${computer.name}.`);
  report(state);

  const listen = (/** @type {Rfb} */ r) => {
    const on = (/** @type {string} */ name, /** @type {(detail: any) => void} */ handler) =>
      r.addEventListener(name, (event) => handler(/** @type {CustomEvent} */ (event).detail ?? {}));
    on("connect", () => {
      report({
        phase: "connected",
        ...note("state.connected", { name: computer.name }, `Connected to ${computer.name}.`),
      });
      r.focus();
    });
    on("desktopname", ({ name }) => {
      if (typeof name === "string" && name) report({ ...state, desktop: name });
    });
    on("credentialsrequired", async ({ types }) => {
      // A sign-in that would send the password as it is over the network (VeNCrypt's Plain,
      // Tight's Unix logon) is not answered, unless the connection stays on this computer (an
      // SSH tunnel to localhost).
      const scheme = /** @type {{ _rfbAuthScheme?: number }} */ (r)._rfbAuthScheme;
      if (scheme !== undefined && CLEAR_TEXT.has(scheme) && !onThisComputer(computer.host)) {
        stopped = true;
        end(
          note(
            "state.clearText",
            { name: computer.name },
            `${computer.name} asks for the password in clear text over the network, so it was not sent. ` +
              "Turn on its VNC password or Apple sign-in, or reach it through an SSH tunnel.",
          ),
        );
        r.disconnect();
        return;
      }
      report({
        phase: "signing-in",
        ...note(
          "state.signinAsk",
          { name: computer.name },
          `${computer.name} asks you to sign in.`,
        ),
      });
      const ask = { types: Array.isArray(types) ? types : ["password"] };
      const answer = await options.credentials(
        computer.username ? { ...ask, username: computer.username } : ask,
      );
      if (stopped || !rfb) return;
      if (!answer) {
        stopped = true;
        rfb.disconnect();
        return;
      }
      report({
        phase: "connecting",
        ...note("state.signingIn", { name: computer.name }, `Signing in to ${computer.name}…`),
      });
      rfb.sendCredentials(answer);
    });
    on("serververification", async ({ publickey }) => {
      const trusted = await options.trust(await fingerprintOf(publickey));
      if (stopped || !rfb) return;
      if (trusted) rfb.approveServer();
      else {
        stopped = true;
        rfb.disconnect();
      }
    });
    on("securityfailure", ({ reason }) => {
      refusal = typeof reason === "string" ? reason : "";
      refused = true;
    });
    on("disconnect", ({ clean }) => {
      rfb = null;
      if (refused) {
        const reason = refusal || "the user name or password is wrong";
        end(
          refusal
            ? note(
                "state.refused",
                { name: computer.name, reason },
                `${computer.name} refused the sign-in: ${reason}.`,
              )
            : note(
                "state.refusedDefault",
                { name: computer.name },
                `${computer.name} refused the sign-in: ${reason}.`,
              ),
        );
      } else if (stopped || clean) end(gone());
      else
        end(
          note("state.ended", { name: computer.name }, `The connection to ${computer.name} ended.`),
        );
    });
  };

  const apply = () => {
    if (!rfb) return;
    rfb.scaleViewport = fit;
    rfb.clipViewport = !fit;
    rfb.viewOnly = viewOnly;
  };

  void open(options, () => !stopped).then(
    (channel) => {
      if (stopped) {
        channel.close();
        end(gone());
        return;
      }
      // Shared: whoever already looks at that screen stays connected.
      rfb = new RFB(target, channel, { shared: true });
      rfb.resizeSession = false;
      rfb.focusOnClick = true;
      rfb.showDotCursor = true;
      // The page's own background (a token) shows around a scaled screen, not noVNC's grey.
      rfb.background = "transparent";
      apply();
      listen(rfb);
    },
    (error) => end(failureNote(error, computer)),
  );

  return {
    get state() {
      return state;
    },
    get viewOnly() {
      return viewOnly;
    },
    get fit() {
      return fit;
    },
    /** @param {boolean} on */
    setViewOnly(on) {
      viewOnly = on;
      apply();
    },
    /** @param {boolean} on */
    setFit(on) {
      fit = on;
      apply();
    },
    focus() {
      rfb?.focus();
    },
    disconnect() {
      if (state.phase === "ended") return;
      stopped = true;
      if (rfb) rfb.disconnect();
      else if (state.phase === "connecting") end(gone());
    },
  };
}
