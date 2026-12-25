// How desk-markdown looks, for desk-markdown alone.
export const css = `
:host {
  display: block;
  color: var(--desk-text);
  font: inherit;
  font-size: var(--desk-text-sm);
  line-height: 1.5;
}
:host([hidden]) {
  display: none;
}
h1,
h2,
h3,
h4,
h5,
h6 {
  margin: 12px 0 6px;
  color: var(--desk-text);
  font-size: 15px;
  line-height: 1.3;
}
h1 {
  font-size: 18px;
}
p,
ul,
ol,
pre,
blockquote,
.table {
  margin: 0 0 8px;
}
li > :is(ul, ol, p) {
  margin-bottom: 0;
}
code {
  padding: 0 4px;
  border-radius: var(--desk-radius-sm);
  background: var(--desk-code-surface);
  color: var(--desk-text);
  font-family: var(--desk-font-mono);
  font-size: var(--desk-text-xs);
}
pre {
  padding: var(--desk-space-2) var(--desk-space-3);
  overflow: auto;
  border: 1px solid var(--desk-border);
  border-radius: var(--desk-radius-md);
  background: var(--desk-code-surface);
  line-height: 1.6;
  tab-size: 2;
}
pre code {
  padding: 0;
  background: none;
}
blockquote {
  padding-left: 10px;
  border-left: 2px solid var(--desk-border);
  color: var(--desk-text-muted);
}
hr {
  margin: var(--desk-space-4) 0;
  border: 0;
  border-top: 1px solid var(--desk-border);
}
a {
  color: var(--desk-primary-text);
  text-decoration: underline;
  cursor: pointer;
}
a:focus-visible {
  outline: var(--desk-focus-width) solid var(--desk-ring);
  outline-offset: 2px;
}
.alt {
  color: var(--desk-text-muted);
  font-style: italic;
}
img {
  max-width: 100%;
  height: auto;
  border-radius: var(--desk-radius-sm);
  vertical-align: middle;
}
/* A table wider than the page scrolls by itself; a column keeps room for a word or two. */
.table {
  overflow-x: auto;
}
table {
  border-spacing: 0;
}
th,
td {
  min-width: 4em;
  padding: var(--desk-table-cell-padding-y) var(--desk-table-cell-padding-x);
  border-bottom: 1px solid var(--desk-table-row-border);
  text-align: start;
  vertical-align: top;
}
th {
  background: var(--desk-table-header-bg);
  color: var(--desk-text-muted);
  font-weight: 600;
}
tbody tr:nth-child(even) {
  background: var(--desk-table-stripe-bg);
}
[data-align="left"] {
  text-align: left;
}
[data-align="center"] {
  text-align: center;
}
[data-align="right"] {
  text-align: right;
}
/* A task's box shows whether it is done, where a bullet would stand. */
ul > .task {
  list-style: none;
}
.box {
  display: inline-grid;
  box-sizing: border-box;
  place-items: center;
  width: var(--desk-check-size);
  height: var(--desk-check-size);
  margin-inline-end: var(--desk-space-2);
  border: 1px solid var(--desk-input);
  border-radius: var(--desk-radius-sm);
  vertical-align: text-bottom;
}
ul > .task > .box {
  margin-inline-start: calc(-1 * var(--desk-check-size) - var(--desk-space-2));
}
.box[data-done] {
  border-color: var(--desk-check-accent);
  background: var(--desk-check-accent);
  color: var(--desk-primary-foreground);
}
.box[data-done]::before {
  width: 25%;
  height: 55%;
  margin-top: -12%;
  border: solid currentcolor;
  border-width: 0 2px 2px 0;
  rotate: 45deg;
  content: "";
}
:host([density="compact"]) {
  font-size: var(--desk-text-xs);
  line-height: 1.4;
}
`;
