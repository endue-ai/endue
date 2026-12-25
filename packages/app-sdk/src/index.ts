export type {
  BridgeEvent,
  BridgeMethod,
  BridgeRequest,
  BridgeResponse,
  DataReadPermission,
  EventName,
  Grant,
  GrantDuration,
  Item,
  ItemChange,
  ItemKind,
  ItemPage,
  ItemQuery,
  ItemSource,
  Language,
  LogEntry,
  LogLevel,
  MessageCatalog,
  MessageParams,
  ParamsOf,
  Permission,
  PermRequestResult,
  ResultOf,
  Setting,
  SurfacePlacement,
  UniversalData,
  UniversalEntry,
  UniversalSource,
  UniversalType,
  UniversalView,
  View,
  ViewComponent,
  ViewNode,
  ViewSummary,
} from "@endue-ai/bridge";
export { BridgeCallError } from "@endue-ai/bridge";
export {
  type Answer,
  type AnswerShown,
  answerWith,
  type FocusOptions,
  focusOfBoxes,
  focusOn,
  gistOf,
  joinFocus,
} from "./answer-with";
export {
  type AppCommands,
  CommandFailed,
  type CommandFrom,
  type CommandInfo,
  fromAnAgent,
  type Invocation,
  madeFor,
  type RunOptions,
} from "./commands";
export type {
  AppEvents,
  AppLog,
  AppPerm,
  AppSettings,
  SurfaceOptions,
} from "./context";
export { CUSTOM_STYLE_ID, type CustomState } from "./custom";
export { type AppData, type AppViews, readScope } from "./data";
export type {
  AppDnd,
  DeskData,
  DeskPath,
  DraggableOptions,
  DragImage,
  DragKeys,
  DragOver,
  DragResult,
  DragStart,
  Drop,
  DropAnswer,
  DropEffect,
  DropHandler,
  DropOptions,
  DropTarget,
  PointerLike,
} from "./dnd/types";
export { DRAG_THRESHOLD, draggable } from "./drag";
export {
  type ByteSource,
  byteSource,
  type FileRef,
  type ReadBytesOptions,
  readBytes,
} from "./files";
export {
  type FileHistoryOptions,
  type FsRestoreResult,
  type FsVersion,
  fileHistory,
  restoreFile,
} from "./history";
export type { AppMessages, CatalogLoader } from "./messages";
export {
  fitFiles,
  type KeepFilesOptions,
  type KeptFile,
  type KeptFiles,
  type KeptState,
  keepFiles,
  type OpenFile,
} from "./open-files";
export {
  type AppMessage,
  type CommandOutcome,
  type FollowHandlers,
  type HostMessage,
  isDeskKey,
  type KeyPress,
  type ThemeState,
  type Transport,
  windowTransport,
} from "./protocol";
export {
  type AppBridge,
  type AppContext,
  type AppState,
  type AppSurface,
  type AppTheme,
  connect,
  defineUiApp,
  type UiApp,
} from "./sdk";
export {
  type FileHere,
  filesHere,
  offerStart,
  type StartHere,
  type StartKeys,
  type StartWords,
  startHere,
} from "./start";
export {
  applyTextChange,
  isTextChange,
  type TextChange,
  textChange,
  textSum,
} from "./text-change";
export {
  type AppUniversal,
  fillArgs,
  type UniversalHandle,
  type UniversalOpenOptions,
  type UniversalViewElement,
  universalItems,
  universalParams,
} from "./universal";
export {
  type FacetItem,
  type FacetState,
  type FacetValue,
  facetArgs,
  facetItems,
  facetValue,
  holdsOn,
  isOff,
  type Shown,
  spread,
} from "./universal-facets";
export {
  assetUrl,
  entriesFromItems,
  parseUniversal,
  UniversalError,
  type UniversalMade,
  universalData,
} from "./universal-load";
export { type UntilRead, untilRead } from "./until-read";
export { startWorker } from "./worker";
export { parseYaml, YamlError } from "./yaml";

export const NAME = "@endue-ai/app-sdk";

export type { SearchDocument, SearchHit } from "@endue-ai/bridge";
export type { AppSearch } from "./search";
