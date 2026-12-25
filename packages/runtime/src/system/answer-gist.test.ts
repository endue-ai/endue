import { expect, test } from "vitest";
import { answerGist, writingLine } from "./answer-gist";
import { replyGist } from "./local-agent-answers";

const FIX = [
  "좋아요, 살펴볼게요.",
  "",
  "## 원인",
  "원인은 토큰을 새로 받을 때 만료 시각을 **초 단위**로 비교한 거예요.",
  "",
  "- `auth/session.ts` 48행",
].join("\n");

test("the gist skips a lead-in and a heading for the line that says what it came to", () => {
  expect(answerGist(FIX)).toBe("원인은 토큰을 새로 받을 때 만료 시각을 초 단위로 비교한 거예요.");
});

test("a line that introduces what follows is a lead-in", () => {
  expect(answerGist("Here's what I found:\n\nThe token expiry is compared in seconds.")).toBe(
    "The token expiry is compared in seconds.",
  );
  expect(answerGist("Sure! Let me check.\nThe build passes on main.")).toBe(
    "The build passes on main.",
  );
});

test("code and tables are not the gist", () => {
  expect(answerGist("```ts\nconst a = 1;\n```\n| a | b |\nIt is one line now.")).toBe(
    "It is one line now.",
  );
});

test("an answer that is only a lead-in keeps it", () => {
  expect(answerGist("네, 알겠어요.")).toBe("네, 알겠어요.");
  expect(answerGist("## Done")).toBe("Done");
});

test("links and code marks read as their words", () => {
  expect(answerGist("See [the PR](https://example.com/pr/1) for `fix/session`.")).toBe(
    "See the PR for fix/session.",
  );
});

test("an empty answer has none; replyGist reads only a run that is done", () => {
  expect(answerGist("\n  \n")).toBeUndefined();
  expect(replyGist({ state: "done", text: FIX })).toBe(answerGist(FIX));
  expect(replyGist({ state: "failed", text: FIX })).toBeUndefined();
});

test("the line being written is the last that is not code or a table, plain", () => {
  expect(
    writingLine("좋아요, 살펴볼게요.\n\n`auth/session.ts`에서 토큰을 갱신하는 부분을 보고"),
  ).toBe("auth/session.ts에서 토큰을 갱신하는 부분을 보고");
  expect(writingLine("Reading the file.\n```ts\n")).toBe("Reading the file.");
  expect(writingLine("| a | b |\n\n")).toBeUndefined();
});
