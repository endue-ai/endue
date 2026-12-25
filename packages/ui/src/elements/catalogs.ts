// The module's words in each of the desk's languages (ADR 0250, ADR 0458). The import attribute lets Node
// load them too: the e2e specs import this package there.
export { default as de } from "./messages/de.json" with { type: "json" };
export { default as en } from "./messages/en.json" with { type: "json" };
export { default as fr } from "./messages/fr.json" with { type: "json" };
export { default as ja } from "./messages/ja.json" with { type: "json" };
export { default as ko } from "./messages/ko.json" with { type: "json" };
export { default as zh } from "./messages/zh.json" with { type: "json" };
