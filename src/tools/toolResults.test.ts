import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PaperlessAPI } from "../api/PaperlessAPI";
import { registerCorrespondentTools } from "./correspondents";
import { registerCustomFieldTools } from "./customFields";
import { registerDocumentTools } from "./documents";
import { registerDocumentTypeTools } from "./documentTypes";
import { registerStoragePathTools } from "./storagePaths";
import { registerTagTools } from "./tags";
import { registerTaskTools } from "./tasks";

const LIST_ITEM = {
  id: 1,
  slug: "invoice",
  name: "Invoice",
  color: "#a6cee3",
  text_color: "#000000",
  match: "",
  is_insensitive: true,
  matching_algorithm: 1,
  document_count: 5,
  owner: 3,
  permissions: {},
  user_can_change: true,
};
const LIST_RESPONSE = { count: 1, next: null, previous: null, all: [1], results: [LIST_ITEM] };

async function withClient(
  api: Record<string, unknown>,
  run: (client: Client) => Promise<void>
): Promise<void> {
  const server = new McpServer({ name: "t", version: "1.0.0" });
  const paperless = api as unknown as PaperlessAPI;
  registerTagTools(server, paperless);
  registerCorrespondentTools(server, paperless);
  registerDocumentTypeTools(server, paperless);
  registerCustomFieldTools(server, paperless);
  registerStoragePathTools(server, paperless);
  registerDocumentTools(server, paperless);
  registerTaskTools(server, paperless);
  const client = new Client({ name: "c", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    await run(client);
  } finally {
    await client.close();
    await server.close();
  }
}

async function callJson(client: Client, name: string, args: Record<string, unknown>) {
  const result = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    content: Array<{ text: string }>;
  };
  assert.ok(!result.isError, result.content[0]?.text);
  assert.equal(result.content.length, 1, `${name} returned no content`);
  return JSON.parse(result.content[0].text);
}

test("bulk edits of tags, correspondents and document types report their result", async () => {
  await withClient({ bulkEditObjects: async () => ({ result: "OK" }) }, async (client) => {
    for (const [name, ids] of [
      ["bulk_edit_tags", "tag_ids"],
      ["bulk_edit_correspondents", "correspondent_ids"],
      ["bulk_edit_document_types", "document_type_ids"],
    ]) {
      const args = { [ids]: [1], operation: "delete", confirm: true };
      assert.deepEqual(await callJson(client, name, args), { result: "OK" });
    }
  });
});

test("bulk_edit_custom_fields is not offered, Paperless has no such object type", async () => {
  await withClient({}, async (client) => {
    const { tools } = await client.listTools();
    assert.ok(!tools.some((tool) => tool.name === "bulk_edit_custom_fields"));
  });
});

test("list tools omit bookkeeping fields", async () => {
  const list = async () => LIST_RESPONSE;
  const api = { request: list, getCorrespondents: list, getStoragePaths: list };
  await withClient(api, async (client) => {
    for (const name of [
      "list_tags",
      "list_correspondents",
      "list_document_types",
      "list_storage_paths",
      "list_custom_fields",
    ]) {
      const response = await callJson(client, name, {});
      assert.deepEqual(Object.keys(response).sort(), ["count", "next", "previous", "results"], name);
      assert.deepEqual(
        Object.keys(response.results[0]).sort(),
        ["document_count", "id", "matching_algorithm", "name"],
        name
      );
    }
  });
});

test("list tools keep the match rule of items that have one", async () => {
  const request = async () => ({
    ...LIST_RESPONSE,
    results: [{ ...LIST_ITEM, match: "invoice" }],
  });
  await withClient({ request }, async (client) => {
    const [tag] = (await callJson(client, "list_tags", {})).results;
    assert.equal(tag.match, "invoice");
    assert.equal(tag.is_insensitive, true);
  });
});

test("post_document returns a task_id that list_tasks can filter by", async () => {
  const queries: string[] = [];
  const api = {
    postDocument: async () => "3f2b-uuid",
    getTasks: async (query: string) => {
      queries.push(query);
      return [];
    },
  };
  await withClient(api, async (client) => {
    const upload = await callJson(client, "post_document", { file: "aGk=", filename: "a.txt" });
    assert.deepEqual(upload, { task_id: "3f2b-uuid" });
    await callJson(client, "list_tasks", upload);
    assert.deepEqual(queries, ["task_id=3f2b-uuid"]);
  });
});
