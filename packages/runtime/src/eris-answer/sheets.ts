/**
 * What her answers are drawn with (ADR 0895): the kit's answer sheets, in the order the kit joins
 * them for a page (`BASE_SHEETS`), then what is hers alone. What draws a part imports this, so which
 * rule comes later is the same here as in an app's page, whatever imports what first.
 */
import "@endue-ai/ui/answer.css";
import "@endue-ai/ui/answer-figures.css";
import "@endue-ai/ui/answer-controls.css";
import "./parts.css";
