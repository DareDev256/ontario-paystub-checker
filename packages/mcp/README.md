# ontario-paystub-checker-mcp

An MCP server that lets an AI assistant check an Ontario paystub against the *Employment Standards Act, 2000* with tested rules, instead of answering labour-law questions from memory. Every result names the ESA section, shows its working, and refuses when facts are missing or a rule does not apply.

Tools: `check_ontario_paystub`, `ontario_esa_rules` (every rule with its section, quote, source and verified date), `ontario_public_holidays`.

Information, not legal advice. Rules verified 2026-11-15; the server reports when they are stale.

Claude Desktop / Claude Code config:
```json
{ "mcpServers": { "ontario-paystub-checker": { "command": "npx", "args": ["-y", "ontario-paystub-checker-mcp"] } } }
```
(Not yet published to npm.)
