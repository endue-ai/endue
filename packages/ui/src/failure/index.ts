// A failure as a person reads it (ADR 0932, docs/design/errors.md): what kind it is, the words for it
// in the desk's languages, and the kit's error panel that shows them.
export { caught, failureNotice, reported, worded } from "./caught";
export { showFieldError } from "./field";
export {
  type FailureKind,
  failureCode,
  failureKind,
  failureText,
  ownText,
  shareable,
} from "./kind";
export { type ErrorPanel, errorPanel, showError } from "./panel";
export { type Status, showStatus } from "./status";
export { type FailureWords, failureParts, failureWords } from "./words";
