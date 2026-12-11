// The shadow CSS of a view's facets (ADR 0544): the count form as small chips under a card's lines,
// with a thin bar where a facet has `full`, and the list form below the detail. Tokens only.
export const facetsCss = `
.entry-facets {
  display: flex;
  flex-wrap: wrap;
  gap: var(--desk-space-1);
  min-width: 0;
  margin-top: var(--desk-space-1);
}
.entry-facet {
  display: inline-flex;
  flex-direction: column;
  gap: 2px;
  max-width: 100%;
  padding: 1px var(--desk-space-2);
  border: 1px solid var(--desk-border);
  border-radius: var(--desk-radius-sm);
  background: transparent;
  color: var(--desk-text-muted);
  font: inherit;
  font-size: var(--desk-text-xs);
  text-align: start;
}
button.entry-facet {
  cursor: pointer;
}
button.entry-facet:hover {
  background: var(--desk-hover);
  color: var(--desk-text);
}
button.entry-facet:focus-visible,
.facet-row:focus-visible,
.facet-action:focus-visible {
  outline: var(--desk-focus-width) solid var(--desk-ring);
  outline-offset: 1px;
}
.entry-facet-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.entry-facet-bar {
  display: block;
  height: 2px;
  overflow: hidden;
  border-radius: var(--desk-radius-full);
  background: var(--desk-border);
  color: var(--desk-text);
}
.entry-facet-fill {
  display: block;
  height: 100%;
  background: var(--desk-primary);
  color: var(--desk-primary-foreground);
  transform-origin: left center;
}
.facet-lists {
  display: flex;
  flex-direction: column;
  gap: var(--desk-space-3);
  margin-top: var(--desk-space-3);
}
.facet-list-title {
  margin: 0 0 var(--desk-space-1);
  font-size: var(--desk-text-sm);
  font-weight: 600;
}
.facet-rows {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.facet-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--desk-space-2);
  padding: 2px var(--desk-space-1);
  border-radius: var(--desk-radius-sm);
}
.facet-row-detail {
  color: var(--desk-text-muted);
  font-size: var(--desk-text-xs);
}
.facet-action {
  padding: 2px var(--desk-space-2);
  border: 1px solid var(--desk-border);
  border-radius: var(--desk-radius-sm);
  background: var(--desk-card);
  color: var(--desk-text);
  font: inherit;
  font-size: var(--desk-text-xs);
  cursor: pointer;
}
.facet-action:hover {
  background: var(--desk-hover);
}
.facet-off {
  margin: var(--desk-space-2) 0 0;
  color: var(--desk-text-muted);
  font-size: var(--desk-text-xs);
}
`;
