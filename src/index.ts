#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

async function main() {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[asia-content-compliance] stdio server ready");
}

main().catch((err) => {
  console.error("[asia-content-compliance] fatal:", err);
  process.exit(1);
});
