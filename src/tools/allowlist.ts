import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export function parseToolAllowlist(raw: string | undefined): Set<string> | undefined {
  const names = (raw ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  return names.length > 0 ? new Set(names) : undefined;
}

/**
 * Removes every tool not in `allowed`. Must run after all tools are registered.
 * Throws on a name that matches no tool, so a typo cannot silently leave a
 * write tool exposed or hide a read tool.
 */
export function applyToolAllowlist(server: McpServer, allowed: Set<string>): void {
  const registered = (
    server as unknown as { _registeredTools: Record<string, { remove(): void }> }
  )._registeredTools;
  const unknown = [...allowed].filter((name) => !(name in registered));
  if (unknown.length > 0) {
    throw new Error(
      `PAPERLESS_ALLOW_TOOLS names unknown tools: ${unknown.join(", ")}`
    );
  }
  for (const [name, tool] of Object.entries(registered)) {
    if (!allowed.has(name)) tool.remove();
  }
}
