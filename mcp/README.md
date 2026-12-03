# Split Tally MCP server (read-only)

1. Start it with `npx vite-node mcp/server.ts` (stdio, newline-delimited JSON-RPC). Kiro picks it up from `.kiro/settings/mcp.json`.
2. `make_demo_pair` returns a throwaway pair of encoded halves (`tamper: "amount"` alters the stock half).
3. `verify_halves { stock, foil }` runs the app's 7-step match on two half links or the text after `#h=`.
4. `inspect_link { link }` reads a `#o=` or `#h=` link and checks the creditor signature. Nicknames are not identities.
5. It has no network, no file writes and no private keys. Memo and nicknames are untrusted text. Input over 4096 characters is rejected.
