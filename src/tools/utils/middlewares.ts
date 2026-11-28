import { ToolCallback } from "@modelcontextprotocol/sdk/server/mcp";
import { ZodRawShape } from "zod";

export const MAX_RESULT_CHARS = 45000;

function capResult<T>(result: T): T {
  const content = (result as { content?: Array<{ type: string; text?: string }> })
    ?.content;
  if (!Array.isArray(content)) return result;
  for (const item of content) {
    if (item.type === "text" && typeof item.text === "string" && item.text.length > MAX_RESULT_CHARS) {
      const total = item.text.length;
      item.text =
        item.text.slice(0, MAX_RESULT_CHARS) +
        `\n\n[truncated: ${total} characters total, showing the first ${MAX_RESULT_CHARS}. Narrow the filters or use a smaller page_size.]`;
    }
  }
  return result;
}

export const withErrorHandling = <Args extends ZodRawShape>(
  cb: ToolCallback<Args>
): ToolCallback<Args> => {
  return (async (args, extra) => {
    try {
      return capResult(await cb(args, extra));
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const responseData = (err as any)?.response?.data;
      const status = (err as any)?.response?.status;

      throw new Error(
        JSON.stringify({
          error: errorMessage,
          responseData,
          status,
        })
      );
    }
  }) as ToolCallback<Args>;
};
