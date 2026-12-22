import { McpServer } from "@modelcontextprotocol/sdk/server/mcp";
import { z } from "zod";
import { PaperlessAPI } from "../api/PaperlessAPI";
import { withErrorHandling } from "./utils/middlewares";
import { jsonResult, slimListResult } from "./utils/results";
import { buildQueryString } from "./utils/queryString";

export function registerCustomFieldTools(server: McpServer, api: PaperlessAPI) {
  server.tool(
    "list_custom_fields",
    "List all custom fields. IMPORTANT: When a user query may refer to a custom field, you should fetch all custom fields up front (with a large enough page_size), cache them for the session, and search locally for matches by name before making further API calls. This reduces redundant requests and handles ambiguity efficiently.",
    {
      page: z.number().optional(),
      page_size: z.number().optional(),
      name__icontains: z.string().optional(),
      name__iendswith: z.string().optional(),
      name__iexact: z.string().optional(),
      name__istartswith: z.string().optional(),
      ordering: z.string().optional(),
    },
    withErrorHandling(async (args) => {
      const queryString = buildQueryString(args);
      const response = await api.request(
        `/custom_fields/${queryString ? `?${queryString}` : ""}`
      );
      return slimListResult(response);
    })
  );

  server.tool(
    "get_custom_field",
    "Get a specific custom field by ID with full details including data type and extra configuration.",
    { id: z.number() },
    withErrorHandling(async (args, extra) => {
      const response = await api.getCustomField(args.id);
      return jsonResult(response);
    })
  );

  server.tool(
    "create_custom_field",
    "Create a new custom field with a specified data type (string, url, date, boolean, integer, float, monetary, documentlink, or select). For monetary fields, values must use currency code prefix format (e.g., USD10.00, GBP123.45) — NOT trailing symbol format (e.g., 10.00$).",
    {
      name: z.string(),
      data_type: z.enum([
        "string",
        "url",
        "date",
        "boolean",
        "integer",
        "float",
        "monetary",
        "documentlink",
        "select",
      ]),
      extra_data: z.record(z.string(), z.unknown()).nullable().optional(),
    },
    withErrorHandling(async (args, extra) => {
      const response = await api.createCustomField(args);
      return jsonResult(response);
    })
  );

  server.tool(
    "update_custom_field",
    "Update an existing custom field's name, data type, or extra configuration data.",
    {
      id: z.number(),
      name: z.string().optional(),
      data_type: z
        .enum([
          "string",
          "url",
          "date",
          "boolean",
          "integer",
          "float",
          "monetary",
          "documentlink",
          "select",
        ])
        .optional(),
      extra_data: z.record(z.string(), z.unknown()).nullable().optional(),
    },
    withErrorHandling(async (args, extra) => {
      const { id, ...data } = args;
      const response = await api.updateCustomField(id, data);
      return jsonResult(response);
    })
  );

  server.tool(
    "delete_custom_field",
    "⚠️ DESTRUCTIVE: Permanently delete a custom field from the entire system. This will remove the field from ALL documents that use it.",
    { 
      id: z.number(),
      confirm: z.boolean().describe("Must be true to confirm this destructive operation"),
    },
    withErrorHandling(async (args, extra) => {
      if (!args.confirm) {
        throw new Error("Confirmation required for destructive operation. Set confirm: true to proceed.");
      }
      await api.deleteCustomField(args.id);
      return jsonResult({ status: "deleted" });
    })
  );
}
