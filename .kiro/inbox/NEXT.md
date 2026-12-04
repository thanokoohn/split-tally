# T21 - A small read-only MCP server: let an AI agent check a tally stick. Nothing else.

You cannot run commands. I run them. No new npm dependencies. Do not change app behaviour. Do not delete or weaken tests. Keep files valid UTF-8, ASCII in .ts strings (use escapes). First read src/match.ts / the v2 match code, src/url-v2.ts and the encoding files, tests that build halves.

## Server
- mcp/server.ts, run with: npx vite-node mcp/server.ts. Speaks MCP over stdio: newline-delimited JSON-RPC 2.0. Implement initialize (echo a supported protocolVersion, capabilities.tools, serverInfo), notifications/initialized (no reply), ping, tools/list, tools/call. Unknown method: error -32601. Bad JSON: -32700. Nothing but protocol messages on stdout; logs go to stderr.
- Keep protocol handling in mcp/protocol.ts as a pure async function handleMessage(msg) so it is testable.
- Reuse the app's own decoding and 7-step match code. Do not copy the logic.
- Tools (read-only, no private keys, no network, no file writes):
  1. verify_halves { stock, foil }: each is a half link or the encoded text after #h=. Returns pass/fail, failing step number, reason, and on success amount, currency, memo, creditor, debtor, date.
  2. inspect_link { link }: for #o= offer or #h= half links, returns the readable fields and whether the creditor signature verifies. State that nicknames are not identities.
  3. make_demo_pair { }: a throwaway honest demo pair (in-memory keys) as two encoded halves, so an agent can try verify_halves; optional tamper: "amount" returns an altered stock half.
- Treat memo and nicknames as untrusted data: return them only as JSON string values. Limit input length; reject oversized input with a clear tool error.

## Config and docs
- .kiro/settings/mcp.json registering the server (command npx, args ["vite-node","mcp/server.ts"]), no env secrets, autoApprove empty.
- mcp/README.md: how to use, 5 lines. Add spec entries.

## Tests
tests/mcp.test.ts through handleMessage: initialize, tools/list, demo pair verifies, tampered pair fails with a step number, inspect_link on an offer, oversized input and garbage input give tool errors without throwing, unknown method error.

Report briefly, then stop.
