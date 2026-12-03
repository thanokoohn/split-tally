/**
 * Read-only MCP server for Split Tally, over stdio.
 * Newline-delimited JSON-RPC 2.0. Only protocol messages go to stdout;
 * logs go to stderr.
 *
 * Run: npx vite-node mcp/server.ts
 */

import { createInterface } from 'node:readline';
import { handleLine } from './protocol';

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', (line: string) => {
  if (line.trim().length === 0) return;
  handleLine(line)
    .then((out) => {
      if (out !== null) process.stdout.write(out + '\n');
    })
    .catch((err: unknown) => {
      console.error('split-tally mcp: unexpected error:', err instanceof Error ? err.message : String(err));
    });
});

rl.on('close', () => {
  console.error('split-tally mcp: stdin closed');
});

console.error('split-tally mcp: ready (read-only, stdio)');
