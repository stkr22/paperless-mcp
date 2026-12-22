import assert from "node:assert/strict";
import { test } from "node:test";
import { CallToolResult } from "@modelcontextprotocol/sdk/types";
import { convertDocsWithNames } from "./documentEnhancer";
import { PaperlessAPI } from "./PaperlessAPI";
import { Document, DocumentsResponse } from "./types";
import { createDocument, createPaperlessApiMock } from "../test/mocks/paperlessApi";

const LARGE_DOCUMENT_COUNT = 709;
const MAX_RESPONSE_SIZE_BYTES = 2000;

function getTextContent(result: CallToolResult): string {
  const item = result.content?.[0];
  if (!item || item.type !== "text") {
    throw new Error("Expected text content");
  }
  return item.text;
}

test("convertDocsWithNames omits `all` and keeps paginated JSON shape", async () => {
  const docsResponse: DocumentsResponse = {
    count: 2,
    next: null,
    previous: null,
    all: [1, 2],
    results: [createDocument(), createDocument({ id: 2, title: "Document 2" })],
  };

  const result = await convertDocsWithNames(docsResponse, createPaperlessApiMock());
  const parsed = JSON.parse(getTextContent(result));

  assert.ok(!("all" in parsed));
  assert.deepEqual(parsed.results.map((doc: { id: number }) => doc.id), [1, 2]);
  assert.ok(!("content" in parsed.results[0]));
});

test("convertDocsWithNames keeps responses small when source has large `all` arrays", async () => {
  const docsResponse: DocumentsResponse = {
    count: LARGE_DOCUMENT_COUNT,
    next: "http://localhost:8000/api/documents/?page=2",
    previous: null,
    all: Array.from({ length: LARGE_DOCUMENT_COUNT }, (_, index) => index + 1),
    results: [
      createDocument({
        id: 123,
        title: "Large all payload case",
        content: "x".repeat(2700),
      }),
    ],
  };

  const result = await convertDocsWithNames(docsResponse, createPaperlessApiMock());
  const responseText = getTextContent(result);

  assert.ok(responseText.length < MAX_RESPONSE_SIZE_BYTES);
  const parsed = JSON.parse(responseText);
  assert.ok(!("all" in parsed));
  assert.ok(!("content" in parsed.results[0]));
});

test("convertDocsWithNames returns paginated JSON for empty multi-document results", async () => {
  const docsResponse: DocumentsResponse = {
    count: 0,
    next: null,
    previous: null,
    all: [],
    results: [],
  };

  const result = await convertDocsWithNames(docsResponse, createPaperlessApiMock());
  const parsed = JSON.parse(getTextContent(result));

  assert.deepEqual(parsed, {
    count: 0,
    next: null,
    previous: null,
    results: [],
  });
});

test("convertDocsWithNames leaves out fields Paperless did not return", async () => {
  const partial = { id: 1, title: "T" } as Document;
  const result = await convertDocsWithNames(
    { count: 1, next: null, previous: null, all: [1], results: [partial] },
    createPaperlessApiMock()
  );
  assert.deepEqual(JSON.parse(getTextContent(result)).results, [{ id: 1, title: "T" }]);
});

test("convertDocsWithNames only looks up metadata the documents reference", async () => {
  const calls: string[] = [];
  const lookup = (name: string) => async () => {
    calls.push(name);
    return { results: [{ id: 5, name: "Invoice" }] };
  };
  const api = {
    getCorrespondents: lookup("correspondents"),
    getDocumentTypes: lookup("documentTypes"),
    getTags: lookup("tags"),
    getCustomFields: lookup("customFields"),
  } as unknown as PaperlessAPI;

  const result = await convertDocsWithNames(createDocument({ tags: [5] }), api);

  assert.deepEqual(calls, ["tags"]);
  const doc = JSON.parse(getTextContent(result));
  assert.deepEqual(doc.tags, [{ id: 5, name: "Invoice" }]);
  assert.equal(doc.correspondent, null);
});

test("convertDocsWithNames falls back to ids when a metadata lookup fails", async () => {
  const api = {
    ...createPaperlessApiMock(),
    getTags: async () => {
      throw new Error("403");
    },
  } as unknown as PaperlessAPI;
  const result = await convertDocsWithNames(createDocument({ tags: [5] }), api);
  assert.deepEqual(JSON.parse(getTextContent(result)).tags, [{ id: 5, name: "5" }]);
});
