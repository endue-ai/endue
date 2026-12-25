// The framework-free elements. Their shadow CSS reads only the `--desk-*` custom properties, so a
// page that sets them (tokens.css, or a theme) styles every element without code changes.

import { DeskAgenda } from "./agenda";
import { DeskAgentSession } from "./agent-session";
import { DeskButton } from "./button";
import { DeskCard } from "./card";
import { DeskDialog } from "./dialog";
import { DeskEditTier, EDIT_TIERS, type EditTier } from "./edit-tier";
import { DeskIcon } from "./icon";
import { DeskInput } from "./input";
import { DeskList } from "./list";
import { DeskMarkdown } from "./markdown";
import { DeskMenu } from "./menu";
import { DeskProgress } from "./progress";
import { DeskStat } from "./stat";
import { DeskTable } from "./table";
import { DeskToast } from "./toast";
import { DeskUniversalView } from "./universal";

export type { DeskAgendaEvent, DeskAgendaSelectDetail } from "./agenda";
export * from "./agent-session-model";
export type { DeskSelectDetail } from "./base";
export type { DeskLinkDetail, DeskMarkdownImages } from "./markdown";
export type {
  DeskSortDetail,
  DeskSortDirection,
  DeskTableColumn,
  DeskTableRow,
  DeskTableSelectDetail,
} from "./table";
export type {
  DeskUniversalActionDetail,
  DeskUniversalCommandDetail,
  DeskUniversalMoveDetail,
  DeskUniversalPointDetail,
  DeskUniversalRangeDetail,
  DeskUniversalSelectDetail,
  DeskUniversalSendDetail,
  DeskUniversalTypeDetail,
  DeskUniversalViewSpec,
} from "./universal-head";
export type { EditTier };
export {
  DeskAgenda,
  DeskAgentSession,
  DeskButton,
  DeskCard,
  DeskDialog,
  DeskEditTier,
  DeskIcon,
  DeskInput,
  DeskList,
  DeskMarkdown,
  DeskMenu,
  DeskProgress,
  DeskStat,
  DeskTable,
  DeskToast,
  DeskUniversalView,
  EDIT_TIERS,
};

/** The elements by tag name. */
export const elements = {
  "desk-button": DeskButton,
  "desk-input": DeskInput,
  "desk-list": DeskList,
  "desk-dialog": DeskDialog,
  "desk-menu": DeskMenu,
  "desk-toast": DeskToast,
  "desk-table": DeskTable,
  "desk-agenda": DeskAgenda,
  "desk-stat": DeskStat,
  "desk-markdown": DeskMarkdown,
  "desk-card": DeskCard,
  "desk-progress": DeskProgress,
  "desk-edit-tier": DeskEditTier,
  "desk-universal-view": DeskUniversalView,
  "desk-agent-session": DeskAgentSession,
  "desk-icon": DeskIcon,
} as const;

/** Define every element that is not defined yet; safe to call more than once. */
export function defineElements(registry: CustomElementRegistry = customElements): void {
  for (const [name, element] of Object.entries(elements)) {
    if (!registry.get(name)) registry.define(name, element);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "desk-button": DeskButton;
    "desk-input": DeskInput;
    "desk-list": DeskList;
    "desk-dialog": DeskDialog;
    "desk-menu": DeskMenu;
    "desk-toast": DeskToast;
    "desk-table": DeskTable;
    "desk-agenda": DeskAgenda;
    "desk-stat": DeskStat;
    "desk-markdown": DeskMarkdown;
    "desk-card": DeskCard;
    "desk-progress": DeskProgress;
    "desk-edit-tier": DeskEditTier;
    "desk-universal-view": DeskUniversalView;
    "desk-agent-session": DeskAgentSession;
    "desk-icon": DeskIcon;
  }
}
