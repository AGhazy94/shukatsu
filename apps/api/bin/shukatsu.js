#!/usr/bin/env node
// stdout carries only MCP protocol messages, so console output goes to stderr before any module loads.
console.log = console.error;
console.info = console.error;
console.debug = console.error;

const { register } = await import("tsx/esm/api");
register({ tsconfig: new URL("../tsconfig.json", import.meta.url).pathname });
await import("../src/cli.ts");
