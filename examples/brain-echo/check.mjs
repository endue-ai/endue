// The desk's check (Desk ADR 0671): after a turn that changed something it sends the person's line
// once more, with a part before it that asks for the check. brain-echo checks the line as one part,
// and never makes the line's calls again.

const CHECK = "desk_eris_check";
/** The most characters of a part the desk takes. */
const PART = 200;

/** The call of the check that `body` asks for on the line `said`; null when it asks for none. */
export function checkCall(body, said) {
  const before = body.message.content.slice(0, -1);
  const asked = before.some((part) => part.text?.includes(`Call ${CHECK} with each part`));
  const offered = (body.tools ?? []).some((tool) => tool.name === CHECK);
  if (!asked || !offered) return null;
  return { name: CHECK, arguments: { parts: [{ part: said.slice(0, PART), state: "met" }] } };
}
