// @endue-ai/ui as an app's page imports it (the desk serves it as /_desk/ui.js): what the kit exports,
// and its elements by tag name. The kit lists them too (packages/ui/src/elements/index.ts), but that
// list does not pass with noImplicitAny off: agent-session-model.ts starts an array with no type.
import type { DeskAgenda } from "../../packages/ui/src/elements/agenda";
import type { DeskButton } from "../../packages/ui/src/elements/button";
import type { DeskCard } from "../../packages/ui/src/elements/card";
import type { DeskDialog } from "../../packages/ui/src/elements/dialog";
import type { DeskEditTier } from "../../packages/ui/src/elements/edit-tier";
import type { DeskInput } from "../../packages/ui/src/elements/input";
import type { DeskList } from "../../packages/ui/src/elements/list";
import type { DeskMarkdown } from "../../packages/ui/src/elements/markdown";
import type { DeskMenu } from "../../packages/ui/src/elements/menu";
import type { DeskProgress } from "../../packages/ui/src/elements/progress";
import type { DeskStat } from "../../packages/ui/src/elements/stat";
import type { DeskTable } from "../../packages/ui/src/elements/table";
import type { DeskToast } from "../../packages/ui/src/elements/toast";
import type { DeskUniversalView } from "../../packages/ui/src/elements/universal";

export * from "../../packages/ui/src/index";

/** Define every element that is not defined yet; the import alone does it too. */
export declare function defineElements(registry?: CustomElementRegistry): void;

declare global {
  interface HTMLElementTagNameMap {
    "desk-agenda": DeskAgenda;
    "desk-button": DeskButton;
    "desk-card": DeskCard;
    "desk-dialog": DeskDialog;
    "desk-edit-tier": DeskEditTier;
    "desk-input": DeskInput;
    "desk-list": DeskList;
    "desk-markdown": DeskMarkdown;
    "desk-menu": DeskMenu;
    "desk-progress": DeskProgress;
    "desk-stat": DeskStat;
    "desk-table": DeskTable;
    "desk-toast": DeskToast;
    "desk-universal-view": DeskUniversalView;
  }
}
