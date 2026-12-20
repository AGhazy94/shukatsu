import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

/** Serves until the client closes stdin, then resolves. */
export async function serveStdio(server: McpServer) {
  const transport = new StdioServerTransport();
  const closed = new Promise<void>((resolve) => {
    transport.onclose = resolve;
    process.stdin.on("end", resolve);
  });
  await server.connect(transport);
  await closed;
  await server.close();
}
