// The DOM-free part of the package, safe to import in Node. The elements live at
// `@endue-ai/ui/elements`; the browser bundle (src/bundle.ts) carries both.

export { hasIcon, ICONS, type IconName, iconPath } from "./icons";
export { productName, productText } from "./product-name";
export {
  PRODUCT_SCALE,
  PRODUCTS,
  type Product,
  type ProductPiece,
  productSize,
  splitProducts,
} from "./products";
export {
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
