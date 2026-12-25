// The shadow CSS of Needs you (the attention presentation), the lines under an entry's title and the
// actions on it (ADR 0542): tokens only, like the rest of desk-universal-view. An agent's ring is
// neutral here; its parts (`agent-mark hue-<1..10>`) let a page give each agent a chart colour.
export const attentionCss = `
.attention {
  display: flex;
  flex-direction: column;
  gap: var(--desk-space-2);
}
.attention .entry {
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  border-inline-start-width: 3px;
}
.attention .entry > :not(.entry-agent) {
  grid-column: 1;
}
.attention .entry[data-rule="waiting"] {
  border-inline-start-color: var(--desk-warning-border);
}
.attention .entry[data-rule="failed"] {
  border-inline-start-color: var(--desk-danger-border);
}
.attention .entry[data-rule="quiet"] {
  border-inline-start-color: var(--desk-info-border);
}
.attention .entry[data-seen] {
  border-inline-start-color: var(--desk-border);
}
.attention-empty {
  margin: 0;
  padding: var(--desk-space-4) var(--desk-space-3);
  color: var(--desk-text-muted);
  text-align: center;
}
.attention .attention-rule {
  margin: var(--desk-space-2) 0;
  border-top: 1px solid var(--desk-border);
}
.entry-agent {
  display: inline-flex;
  grid-row: 1;
  grid-column: 2;
  align-items: center;
  gap: var(--desk-space-1);
  color: var(--desk-text-muted);
  font-size: var(--desk-text-xs);
}
.entry-agent-mark {
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 2px solid var(--desk-border);
  border-radius: var(--desk-radius-full);
  color: var(--desk-text);
  font-size: var(--desk-text-2xs);
  font-weight: 600;
  text-transform: uppercase;
}
.entry-lines {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.entry-line {
  overflow: hidden;
  color: var(--desk-text-muted);
  font-size: var(--desk-text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.entry-line-label {
  margin-inline-end: var(--desk-space-1);
  color: var(--desk-text);
}
.entry-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--desk-space-1);
  margin-top: var(--desk-space-1);
}
.entry-action {
  padding: 2px var(--desk-space-2);
  border: 1px solid var(--desk-border);
  border-radius: var(--desk-radius-sm);
  background: var(--desk-card);
  color: var(--desk-text);
  font: inherit;
  font-size: var(--desk-text-xs);
  cursor: pointer;
}
.entry-action:hover {
  background: var(--desk-hover);
}
.entry-action:focus-visible {
  outline: var(--desk-focus-width) solid var(--desk-ring);
  outline-offset: 1px;
}
.entry-action:first-child {
  border-color: var(--desk-primary-border);
}
[data-windowed] > .entry {
  box-sizing: border-box;
  overflow: hidden;
}
`;
