// The shadow CSS of desk-universal-view's chart (ADR 0637, ADR 0887, ADR 0894): tokens only, like
// the rest of the view. Marks take their colour as an SVG fill or stroke. One position at a time is
// lit: it keeps the colour, the others step back to grey, and a tag stands over it. What moves
// glides over the motion tokens, which are 0 under reduced motion.
export const chartCss = `
.chart {
  display: flex;
  flex-direction: column;
  gap: var(--desk-space-2);
  margin: 0;
}
/* Over the plot, one line that is kept while empty, for the tag of a value at the top: the series
   by name, and at the end the unit, over the axis that counts in it. */
.chart-head {
  order: -1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--desk-space-3);
  min-height: var(--desk-space-5);
  color: var(--desk-text-muted);
  font-size: var(--desk-text-xs);
}
.chart-unit {
  flex: none;
  margin-inline-start: auto;
}
.chart-frame {
  display: grid;
  grid-template-columns: minmax(0, 1fr) max-content;
  gap: var(--desk-space-2) var(--desk-space-3);
}
/* The plot measures its tag and its cross-line (cqw, cqh). A page that gives the chart more room
   says how high with --chart-height. */
.chart-plot {
  position: relative;
  height: var(--chart-height, 168px);
  container-type: size;
}
/* The value axis: round numbers, each level with its hairline; the zero line is the stronger. */
.chart-axis,
.chart-grid {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.chart-axis {
  height: var(--chart-height, 168px);
  color: var(--desk-text-muted);
  font-size: var(--desk-text-2xs);
  font-variant-numeric: tabular-nums;
}
.chart-tick {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: 0;
}
.chart-grid,
.chart-hits,
.chart-said {
  position: absolute;
  inset: 0;
}
.chart .grid {
  height: 0;
  border-block-start: 1px solid var(--desk-border);
}
.chart .grid[data-zero] {
  border-color: var(--desk-input);
  opacity: 0.6;
}
/* A column per position holds its marks. */
.chart-hits {
  display: flex;
}
.chart-col {
  position: relative;
  display: flex;
  flex: 1 1 0;
  align-items: flex-end;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  border-radius: var(--desk-radius-sm);
  cursor: pointer;
}
.chart-col:focus-visible {
  outline: var(--desk-focus-width) solid var(--desk-ring);
  outline-offset: 1px;
}
/* A line's first and last points stand at the plot's edges, so their columns are half as wide. */
.chart-col[data-at],
.chart-label[data-at] {
  flex-grow: 0.5;
}
/* A bar: slim, with air around it at any width, its end round and its foot square on the zero line
   (the bar goes on past its picture's edge), a little lighter towards its foot. */
.chart-bar {
  position: relative;
  flex: 0 1 24px;
  min-width: 0;
  min-height: 2px;
  mask-image: linear-gradient(black, transparent 200%);
  transition: bottom var(--desk-motion-base) var(--desk-easing),
    height var(--desk-motion-base) var(--desk-easing);
}
.chart-bar[data-value="zero"] {
  min-height: 0;
}
.chart-bar[data-value="under"] {
  mask-image: linear-gradient(to top, black, transparent 200%);
}
.chart-bar:first-child {
  margin-inline-start: 12%;
}
.chart-bar:last-child {
  margin-inline-end: 12%;
}
.chart .bar {
  height: calc(100% + 8px);
  fill: var(--desk-chart-1);
  transform-box: fill-box;
  transform-origin: 50% 100%;
  transition: fill var(--desk-motion-fast) ease, fill-opacity var(--desk-motion-fast) ease;
  animation: chart-rise var(--desk-motion-slow) var(--desk-easing) backwards;
}
.chart-bar[data-value="under"] .bar {
  y: -8px;
  transform-origin: 50% 0;
}
@keyframes chart-rise {
  from { transform: scaleY(0); }
}
/* Lines and the area under one, stretched over the plot; they are drawn from the start on. */
.chart-lines,
.chart-area {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  animation: chart-draw calc(var(--desk-motion-slow) * 2) var(--desk-easing) backwards;
}
.chart-area {
  mask-image: linear-gradient(black, transparent);
}
@keyframes chart-draw {
  from { clip-path: inset(-8px 100% -8px -8px); }
  to { clip-path: inset(-8px); }
}
.chart .line {
  stroke: var(--desk-chart-1);
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}
.chart .area {
  fill: var(--desk-chart-1);
  fill-opacity: 0.28;
}
.chart .line,
.chart .area {
  transition: d var(--desk-motion-base) var(--desk-easing);
}
/* A dot in its halo: each line's last value, else the values of the position lit. */
.chart .chart-dot {
  position: absolute;
  left: 50%;
  width: 16px;
  height: 16px;
  opacity: 0;
  pointer-events: none;
  scale: 0.5;
  translate: -50% -50%;
  transition: top var(--desk-motion-base) var(--desk-easing),
    opacity var(--desk-motion-fast) ease, scale var(--desk-motion-fast) var(--desk-easing);
}
.chart-col[data-at="start"] .chart-dot {
  left: 0;
}
.chart-col[data-at="end"] .chart-dot,
.chart-spark .chart-dot {
  left: 100%;
}
.chart .dot {
  fill: var(--desk-chart-1);
}
.chart .halo {
  fill-opacity: 0.24;
}
.chart .chart-dot[data-last],
.chart[data-lit] .chart-col[data-lit] .chart-dot {
  opacity: 1;
  scale: 1;
}
.chart[data-lit] .chart-dot[data-last] {
  opacity: 0;
  scale: 0.5;
}
/* One position lit: the other bars step back to grey. */
.chart[data-lit] .chart-col:not([data-lit]) .bar {
  fill: var(--desk-input);
  fill-opacity: 0.55;
}
@media (prefers-contrast: more) {
  .chart[data-lit] .chart-col:not([data-lit]) .bar {
    fill-opacity: 1;
  }
}
/* The desk's own high contrast, where the page's root says it. */
:host-context([data-contrast="high"]) .chart[data-lit] .chart-col:not([data-lit]) .bar {
  fill-opacity: 1;
}
.chart-cross {
  position: absolute;
  inset-block: 0;
  left: 0;
  width: 0;
  border-inline-start: 1px solid var(--desk-input);
  transition: translate var(--desk-motion-fast) var(--desk-easing);
}
/* Its tag: over one value, beside several, always whole on the plot. It comes in where it stands
   and glides from one position to the next. The clear edge is the one forced colours draw. */
.chart-tag {
  position: absolute;
  bottom: 0;
  left: 0;
  z-index: 1;
  display: flex;
  align-items: baseline;
  gap: var(--desk-space-2);
  box-sizing: border-box;
  max-width: 100%;
  padding: 2px var(--desk-space-2);
  border: 1px solid transparent;
  border-radius: var(--desk-radius-md);
  background: var(--desk-tooltip);
  color: var(--desk-tooltip-text);
  font-size: var(--desk-text-xs);
  line-height: var(--desk-space-5);
  white-space: nowrap;
  pointer-events: none;
  transition: translate var(--desk-motion-base) var(--desk-easing);
  animation: chart-tag var(--desk-motion-fast) var(--desk-easing);
}
@keyframes chart-tag {
  from { opacity: 0; }
}
/* A chart that just came: what stands on its marks waits for them. */
.chart[data-new] .chart-tag,
.chart[data-new] .chart-cross,
.chart[data-new] .chart-dot {
  animation: chart-tag var(--desk-motion-base) var(--desk-easing) var(--desk-motion-slow) backwards;
}
.chart[data-several] .chart-tag {
  top: 0;
  bottom: auto;
  flex-direction: column;
  align-items: stretch;
  gap: 0;
  padding: var(--desk-space-1) var(--desk-space-3) var(--desk-space-2);
}
.chart-tag-x,
.chart-tag-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.chart-tag-row {
  display: flex;
  align-items: baseline;
  gap: var(--desk-space-1);
  min-width: 0;
}
.chart-tag-name {
  flex: 1 1 auto;
  margin-inline: var(--desk-space-1) var(--desk-space-3);
}
.chart-tag-value {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
/* Forced colours drop the greys: the picked column keeps an edge in the text's colour. */
@media (forced-colors: active) {
  .chart-col[aria-pressed="true"] {
    outline: 2px solid currentcolor;
  }
}
/* The names under the plot, the lit one in the text's colour. */
.chart-labels {
  display: flex;
  color: var(--desk-text-muted);
  font-size: var(--desk-text-xs);
}
.chart-label {
  flex: 1 1 0;
  box-sizing: border-box;
  min-width: 0;
  padding-inline: 2px;
  overflow: hidden;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color var(--desk-motion-fast) ease;
}
.chart-label[data-lit] {
  color: var(--desk-text);
  font-weight: 600;
}
/* A line's first and last names stand at the plot's edges, as their points do; one name of a few
   stands where its position starts. */
.chart-label[data-at="start"] {
  padding-inline-start: 0;
  text-align: start;
}
.chart-label[data-at="end"] {
  padding-inline-end: 0;
  text-align: end;
}
/* A sparkline: the line alone, as tall as a row, with room for its last dot. */
.chart-spark {
  position: relative;
  height: var(--desk-space-10);
  margin: var(--desk-space-2) var(--desk-space-2) var(--desk-space-1) var(--desk-space-1);
}
/* A few series (ADR 0637): each in one of the theme's chart colours, named in the legend. */
.chart .bar.series-1, .chart .dot.series-1, .chart .key.series-1 { fill: var(--desk-chart-1); }
.chart .bar.series-2, .chart .dot.series-2, .chart .key.series-2 { fill: var(--desk-chart-2); }
.chart .bar.series-3, .chart .dot.series-3, .chart .key.series-3 { fill: var(--desk-chart-3); }
.chart .bar.series-4, .chart .dot.series-4, .chart .key.series-4 { fill: var(--desk-chart-4); }
.chart .bar.series-5, .chart .dot.series-5, .chart .key.series-5 { fill: var(--desk-chart-5); }
.chart .line.series-1 { stroke: var(--desk-chart-1); }
.chart .line.series-2 { stroke: var(--desk-chart-2); }
.chart .line.series-3 { stroke: var(--desk-chart-3); }
.chart .line.series-4 { stroke: var(--desk-chart-4); }
.chart .line.series-5 { stroke: var(--desk-chart-5); }
.chart-legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--desk-space-1) var(--desk-space-4);
}
.chart-legend-item {
  display: inline-flex;
  align-items: center;
  gap: var(--desk-space-2);
}
.chart .chart-swatch {
  flex: none;
  align-self: center;
}
`;
