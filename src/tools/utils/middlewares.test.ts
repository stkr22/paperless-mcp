import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_ERROR_CHARS, MAX_RESULT_CHARS, withErrorHandling } from "./middlewares";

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

test("oversized error bodies are truncated but keep the status", async () => {
  const failing = withErrorHandling(async () => {
    throw Object.assign(new Error("Request failed"), {
      response: { status: 500, data: "<p>x</p>".repeat(20000) },
    });
  }) as any;
  await assert.rejects(failing({}, {}), (error: Error) => {
    assert.ok(error.message.length < MAX_ERROR_CHARS + 100);
    assert.match(error.message, /"error":"Request failed","status":500/);
    assert.match(error.message, /truncated/);
    return true;
  });
});

test("small error bodies pass through as JSON", async () => {
  const failing = withErrorHandling(async () => {
    throw Object.assign(new Error("Bad"), {
      response: { status: 400, data: { name: ["required"] } },
    });
  }) as any;
  await assert.rejects(failing({}, {}), (error: Error) => {
    assert.deepEqual(JSON.parse(error.message), {
      error: "Bad",
      status: 400,
      responseData: { name: ["required"] },
    });
    return true;
  });
});
