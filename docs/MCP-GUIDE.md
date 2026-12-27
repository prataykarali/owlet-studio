# Owlet Studio MCP Server & AI-Agent Integration Guide

Owlet Studio ships with a built-in **Model Context Protocol (MCP)** server implemented in `server/mcpServer.ts` and mounted directly on the Express server (`server.ts`). Coding agents in **VS Code**, **Cursor**, **Claude Desktop**, and custom MCP clients can query active roadmap milestones, mark tasks completed with reflection notes, queue whiteboard explanations, inspect college deadlines, and crawl public syllabi.

---

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/mcp` | JSON-RPC 2.0 MCP endpoint (`initialize`, `tools/list`, `tools/call`, `resources/list`, `resources/read`) |
| `POST` | `/api/mcp/sync` | Syncs browser workspace state (`studentName`, `roadmap`, `courses`) into the server workspace store |
| `GET` | `/api/mcp/workspace` | Reads the synced workspace snapshot and any queued `boardPrompts` |

- **Protocol Version:** `2025-03-26`
- **Server Info:** `{ "name": "ahaboard-studio-mcp", "version": "2.0.0" }`

---

## Authentication

Every `/api/mcp*` route requires one of the following credentials (verified in `server/authSecurity.ts`):

1. **Workspace Bearer Token (Zero-Signup Local or Hosted):**
   - Header: `Authorization: Bearer <YOUR_WORKSPACE_TOKEN>`
   - Format: 16–128 characters matching `^[a-zA-Z0-9_-]{16,128}$`.
   - Copy or rotate your token inside Owlet Studio under **VS Code** or **Sign in → Account**.
2. **Firebase ID Token (Cloud-Synced Accounts):**
   - Header: `Authorization: Bearer <FIREBASE_ID_TOKEN>` or `x-firebase-id-token: <FIREBASE_ID_TOKEN>`
   - Verified server-side using RS256 against Google's public x509 certificates.

---

## Verified MCP Tools

All 6 tools are registered in `MCP_TOOLS` (`server/mcpServer.ts`):

| Tool Name | Category | Required Arguments | Optional Arguments | Description |
| --- | --- | --- | --- | --- |
| `get_today_milestone` | `roadmap` | *(none)* | — | Returns the active roadmap title, daily pacing usage, and the next uncompleted milestone. |
| `complete_roadmap_milestone` | `roadmap` | `milestoneId` | `reflectionNote`, `troubleshootingNote` | Marks a milestone completed, audits notes with Elephant-Goldfish Guard, and updates daily pacing. |
| `explain_concept_on_board` | `whiteboard` | `topic` | `contextSnippet` | Audits input with Elephant-Goldfish Guard and queues a visual whiteboard lesson prompt onto the workspace. |
| `get_college_deadlines` | `college` | *(none)* | — | Lists upcoming exams, labs, assignments, and exam traps across synced college courses. |
| `scrape_college_syllabus` | `college` | `url` | — | Runs free Markdown crawling (Jina Reader + built-in Adaptive DOM with SSRF protection) on a public course/syllabus URL. |
| `discover_study_resources` | `roadmap` | `query` | — | Searches DuckDuckGo, Wikipedia, Wikimedia (or optional Tavily via `x-user-tavily-key`) for tutorials, official docs, and guides. |

## Verified MCP Resources

| Resource URI | MIME Type | Contents |
| --- | --- | --- |
| `ahaboard://roadmap/active` | `application/json` | Active multi-project roadmap snapshot |
| `ahaboard://college/deadlines` | `application/json` | Synced college courses, deadlines, and exam traps |

---

## Client Setup (Copy-Paste)

Replace `http://localhost:3000` with your deployed Owlet Studio URL (e.g. `https://owlet-studio.ai.studio`) and `<YOUR_WORKSPACE_TOKEN>` with the token shown in the **VS Code** tab.

### 1. VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "owlet-studio": {
      "type": "http",
      "url": "http://localhost:3000/api/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_WORKSPACE_TOKEN>"
      }
    }
  }
}
```

### 2. Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "owlet-studio": {
      "url": "http://localhost:3000/api/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_WORKSPACE_TOKEN>"
      }
    }
  }
}
```

### 3. Claude Desktop (`claude_desktop_config.json`)

Claude Desktop supports remote HTTP MCP servers via `mcp-remote`:

```json
{
  "mcpServers": {
    "owlet-studio": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "http://localhost:3000/api/mcp",
        "--header",
        "Authorization: Bearer <YOUR_WORKSPACE_TOKEN>"
      ]
    }
  }
}
```

---

## Quick Verification with `curl`

List all available tools against a local Owlet Studio server:

```bash
curl -sS -X POST http://localhost:3000/api/mcp \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer owlet_demo_token_123456" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' | jq .
```

Queue a whiteboard explanation from the terminal:

```bash
curl -sS -X POST http://localhost:3000/api/mcp \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer owlet_demo_token_123456" \
  -d '{
    "jsonrpc": "2.0",
    "id": 2,
    "method": "tools/call",
    "params": {
      "name": "explain_concept_on_board",
      "arguments": {
        "topic": "Raft Leader Election & Split Votes",
        "contextSnippet": "Compare heartbeat timeouts vs randomized election timeouts"
      }
    }
  }' | jq .
```
