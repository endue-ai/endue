// What a failed act tells the agent, in words it can act on.

/** @param {any} error */
export function explain(error) {
  const code = error?.code;
  const text = error instanceof Error ? error.message : String(error);
  // The request alone was stopped (ADR 0976): there is nothing to resume.
  if (code === "cancelled" && /stopped this request/.test(text)) {
    return "The person stopped this request. Do nothing more for it.";
  }
  if (code === "cancelled" && /stopped/.test(text)) {
    return "The person stopped computer use. Tell them, and ask them to resume it on the Computer page.";
  }
  if (code === "permission_denied" && /did not approve/.test(text)) {
    return "The person did not approve this. Ask them what to do instead.";
  }
  if (code === "permission_denied" && /Accessibility|Screen Recording/.test(text)) {
    return "macOS has not let the desk use the computer yet. Ask the person to open the Computer page and grant it.";
  }
  // No driver at all; one that lacks a single thing (its text recognition, another app's window)
  // says which, and the rest still works.
  if (code === "unsupported" && /no driver|computer use is/.test(text)) {
    return "Computer use is not available on this computer.";
  }
  return text;
}
