import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_RESULT_CHARS, withErrorHandling } from "./middlewares";

const call = (text: string) =>
  (withErrorHandling(async () => ({ content: [{ type: "text", text }] })) as any)({}, {});

test("results over the cap are truncated with a notice", async () => {
  const result = await call("x".repeat(MAX_RESULT_CHARS + 5000));
  const text = result.content[0].text as string;
  assert.ok(text.startsWith("x".repeat(MAX_RESULT_CHARS)));
  assert.match(text, /truncated: 50000 characters total/);
  assert.ok(text.length < MAX_RESULT_CHARS + 300);
});

test("results under the cap pass through unchanged", async () => {
  const result = await call("short");
  assert.equal(result.content[0].text, "short");
});
