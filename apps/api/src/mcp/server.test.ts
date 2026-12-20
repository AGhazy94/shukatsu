import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it } from "vitest";
import type { ServedHandlers } from "@/services";
import { createMcpServer } from "./server";

async function connect(handlers: Partial<ServedHandlers>) {
  const server = createMcpServer(() => handlers as ServedHandlers, "0.0.0-test");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "server-test", version: "0" });
  await client.connect(clientSide);
  return client;
}

it("refuses to send a result that breaks the tool's own output schema", async () => {
  const client = await connect({
    check_text: async () => ({ result: { kind: "not_a_kind_check_text_returns" } }) as never,
  });
  await expect(
    client.callTool({ name: "check_text", arguments: { text: "one two", kind: "body", limit: { kind: "none" } } }),
  ).rejects.toThrow(/output schema/i);
});
