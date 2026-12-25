// The app's words in tests: its catalogs as the desk's runtime reads them (app-sdk's testing words).
import { join } from "node:path";
import { appWords } from "../../../packages/app-sdk/src/testing/words";

export const { catalogs, sayIn, say } = appWords(join(import.meta.dirname, "../messages"));
