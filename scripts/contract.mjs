// Whether a Task issue's contract still stands: the body a maintainer labelled `ai:ready` is the
// contract, so a body edited after that label (by anyone who may edit the issue) is not one an agent
// works from or a pull request is checked against, until a maintainer labels it again. Node 22, no
// dependencies.

/** The GraphQL query for an issue's last edit and its label events. */
export const CONTRACT_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      lastEditedAt
      timelineItems(itemTypes: [LABELED_EVENT], last: 100) {
        nodes { ... on LabeledEvent { createdAt label { name } } }
      }
    }
  }
}`;

/**
 * Whether the contract stands, from the query's `issue`: never edited, or last edited no later than
 * the latest `ai:ready` label.
 * @param {{ lastEditedAt?: string | null, timelineItems?: { nodes?: Array<{ createdAt?: string, label?: { name?: string } }> } } | null | undefined} issue
 */
export function contractStands(issue) {
  if (!issue) return false;
  const ready = (issue.timelineItems?.nodes ?? [])
    .filter((node) => node?.label?.name === "ai:ready" && node.createdAt)
    .map((node) => Date.parse(/** @type {string} */ (node.createdAt)))
    .reduce((latest, at) => Math.max(latest, at), Number.NEGATIVE_INFINITY);
  if (!issue.lastEditedAt) return true;
  return Number.isFinite(ready) && Date.parse(issue.lastEditedAt) <= ready;
}

/** The words for a contract that does not stand. */
export const EDITED = (number) =>
  `Issue #${number} was edited after it was labelled ai:ready: a maintainer reads the edit and labels it again.`;
