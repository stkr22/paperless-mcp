import { CallToolResult } from "@modelcontextprotocol/sdk/types";

export function jsonResult(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data) }] };
}

/**
 * Drops fields an agent never acts on. On an instance with a few hundred tags
 * they are most of the response and push it past the result cap.
 */
export function slimListResult(response: {
  all?: number[];
  results?: object[];
}): CallToolResult {
  const { all, results, ...pagination } = response;
  return jsonResult({
    ...pagination,
    results: (results || []).map((item) => {
      const { slug, color, text_color, owner, permissions, user_can_change, ...slim } =
        item as Record<string, unknown>;
      if (slim.match === "") {
        delete slim.match;
        delete slim.is_insensitive;
      }
      return slim;
    }),
  });
}
