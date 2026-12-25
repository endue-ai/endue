import { expect, type Request, test } from "@playwright/test";
import { port } from "./port";

// The fixture server hands out a page's script as one file (bundles.ts). As modules a page of the shell
// takes 1,600 requests, which was most of each test's time.
test("a page has one script, and each module as a file when a test asks for them", async ({
  page,
}) => {
  const scripts = async (address: string) => {
    let asked = 0;
    const count = (request: Request) => {
      if (request.resourceType() === "script" && request.frame() === page.mainFrame()) asked += 1;
    };
    page.on("request", count);
    await page.goto(address);
    await page.waitForFunction(() => window.__shell !== undefined);
    page.off("request", count);
    return asked;
  };
  expect(await scripts("/shell.html")).toBe(1);
  expect(await scripts("/shell.html?modules=1")).toBeGreaterThan(500);
});

test("a run's server watches no file: at news of its config it would start anew under the tests", async () => {
  // What the Playwright configs tell the server.
  process.env.DESK_E2E_PORT ??= String(port);
  const { default: config } = await import("./vite.config");
  expect(config.server?.watch).toBeNull();
});
