// The DOM-free part of the package, safe to import in Node. The elements live at
// `@endue-ai/ui/elements`; the browser bundle (src/bundle.ts) carries both.

export { pageNumbers, treeKeys } from "./browse";
export {
  type Combobox,
  type ComboboxOptions,
  type ComboOption,
  combobox,
} from "./controls/combobox";
export {
  type ConfirmOptions,
  confirmDialog,
  type Dialog,
  type DialogOptions,
  openDialog,
} from "./controls/dialog";
export { fileDrop } from "./controls/drop";
export { dateField, type MonthOptions, monthPicker } from "./controls/month";
export { type Popover, type PopoverOptions, popover } from "./controls/popover";
export { type Toast, type ToastOptions, toast } from "./controls/toast";
export { type MarkdownLine, type MarkdownMark, markdownMarks } from "./elements/markdown-marks";
export * from "./failure";
export { APP_HUES, type AppHue, hueOfIcon } from "./icon-hues";
export { hasIcon, ICONS, type IconName, iconPath } from "./icons";
export {
  type AppBadge,
  type AppFace,
  type AppMarkSize,
  type AppOfFace,
  appFace,
  appLetters,
  appMark,
  ERIS_APP,
} from "./marks";
export { productName, productText } from "./product-name";
export {
  PRODUCT_SCALE,
  PRODUCTS,
  type Product,
  type ProductPiece,
  productSize,
  splitProducts,
} from "./products";
export { fillRange } from "./range";
export { initials, timeOf } from "./record";
export {
  type AppMarkTokens,
  appMarks,
  type ColorTokens,
  colors,
  components,
  cssVariables,
  layers,
  type MaterialTokens,
  MOTION_TOKENS,
  material,
  type PaperTokens,
  paper,
  propertyOf,
  type ScaleTokens,
  scale,
  type TerminalTokens,
  type ThemeTokens,
  terminal,
  tokens,
} from "./tokens";
export { tokensCss } from "./tokens-css";
export * from "./universal";

export const NAME = "@endue-ai/ui";
