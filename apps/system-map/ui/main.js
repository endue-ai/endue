import "@endue-ai/ui";
import { defineUiApp } from "@endue-ai/app-sdk";
import { allowed, collect } from "./collect.js";
import { mountPage } from "./page.js";

defineUiApp({
  mount(ctx) {
    const page = mountPage(document, {
      supported: /mac/i.test(navigator.userAgentData?.platform ?? navigator.platform),
      t: (key, params) => ctx.messages.t(key, params),
      allowed: () => allowed(ctx),
      collect: (signal, askAgain, early) => collect(ctx, signal, askAgain, early),
    });
    const words = () => {
      document.documentElement.lang = ctx.messages.language();
      page.draw();
    };
    words();
    const off = ctx.messages.onChange(words);
    const dispose = () => {
      off();
      page.dispose();
    };
    window.addEventListener("pagehide", dispose, { once: true });
  },
});
