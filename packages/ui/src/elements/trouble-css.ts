/**
 * The kit's compact error panel (errors.css, ADR 0932) for an element that says a failure inside its own
 * shadow root, where a page's sheets do not reach.
 */
export const troubleCss = `
.desk-error-panel {display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--desk-space-1) var(--desk-space-2);margin:var(--desk-space-2) 0;padding:var(--desk-space-2) var(--desk-space-3);border:1px solid var(--desk-danger-border);border-radius:var(--desk-radius-md);background:var(--desk-danger-soft);color:var(--desk-text);font-size:var(--desk-text-sm)}
.desk-error-panel[data-tone="attention"] {border-color:var(--desk-status-attention);background:var(--desk-status-attention-soft)}
.desk-error-icon {position:relative;top:3px;flex:none;color:var(--desk-danger-text)}
[data-tone="attention"] > .desk-error-icon {color:var(--desk-status-attention-text)}
.desk-error-title {flex:1 1 160px;font-weight:500;overflow-wrap:anywhere}
.desk-error-cause {font-weight:400}
.desk-error-actions {margin-left:auto}
.desk-error-panel .desk-btn {border:1px solid var(--desk-input);border-radius:var(--desk-radius-md);font-size:var(--desk-text-xs)}
.desk-error-details {flex:1 0 100%;color:var(--desk-text-muted);font-size:var(--desk-text-xs)}
.desk-error-details > summary {display:inline-flex;align-items:center;gap:var(--desk-space-1);border-radius:var(--desk-radius-sm);list-style:none}
.desk-error-details[open] > summary > svg {rotate:90deg}
.desk-error-details-body {display:grid;gap:var(--desk-space-2);margin-top:var(--desk-space-2);padding:var(--desk-space-2);border:1px solid var(--desk-border);border-radius:var(--desk-radius-md);background:var(--desk-card)}
.desk-error-details .desk-fact {display:flex;gap:var(--desk-space-2)}
.desk-error-details dd {color:var(--desk-text)}
`;
