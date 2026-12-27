# Owlet Studio Architecture Overview

Owlet Studio is a single-service full-stack TypeScript application pairing a **React 19 + Vite 8 + Tailwind CSS v4** frontend with an **Express + `tsx`** backend that handles AI orchestration, neural TTS, web/syllabus ingestion, security auditing, and Model Context Protocol (MCP) RPC.

---

## High-Level System Diagram

```text
+-------------------------------------------------------------------+
|  Browser (React 19 + Vite 8 + Tailwind CSS v4)                    |
|  - HeroComposer (Topic / Exam Prep / Homework + Sample Lessons)   |
|  - WhiteboardStage (1400x840 SVG canvas, stopwatch, live MCQs)    |
|  - UserScratchpad (separate per-lesson student drawing layer)     |
|  - RoadmapStudio (single-project & multi-course tracks + ZIP)     |
|  - CollegeMcpHub (PDF / URL / ICS / Moodle + live MCP tester)     |
+-------------------------------+-----------------------------------+
                                | HTTP JSON / SSE / Audio
                                v
+-------------------------------------------------------------------+
|  Express Server (server.ts via tsx)                               |
|  - /api/tutor/*      Whiteboard lectures, follow-ups, TTS audio   |
|  - /api/roadmaps/*   Project/course roadmaps & starter scaffolds  |
|  - /api/college/*    PDF syllabus, URL scrape, ICS, Moodle sync   |
|  - /api/mcp*         JSON-RPC 2.0 MCP server (6 tools, 2 res)     |
+--------+---------------------+--------------------+---------------+
         |                     |                    |
         v                     v                    v
  Elephant-Goldfish      AI & Media Layer     Free Web Discovery
  (egmSecurityGuard.ts   (geminiClient.ts,    (scraperAndTavily.ts:
   & urlSecurity.ts)      nvidiaClient.ts,     Jina Reader, Adaptive
  - SSRF IP blocking      edgeTts.ts,          DOM, Wikipedia,
  - Prompt injection      fileProcessor.ts)    Wikimedia, DuckDuckGo)
  - XSS & secret scan
  - Path traversal
```

---

## Key Directory Layout

| Path | Responsibility |
| --- | --- |
| `index.html` | App entry document with SEO/GEO metadata, Schema.org JSON-LD, PWA manifest, and Google Fonts. |
| `public/` | Brand SVGs (`owlet-logo.svg`, `owlet-icon.svg`, `favicon.svg`), `og-preview.png`, real app screenshots, `robots.txt`, `sitemap.xml`, `llms.txt`, `llms-full.txt`, and `manifest.webmanifest`. |
| `src/App.tsx` | Top-level view router (`home`, `board`, `roadmaps`, `college`, `vscode`), theme switcher, localStorage/Firebase sync, and BYOK key modal. |
| `src/components/` | Interactive UI modules (`HeroComposer`, `WhiteboardStage`, `BoardPrimitiveRenderer`, `UserScratchpad`, `RoadmapStudio`, `CollegeMcpHub`). |
| `src/data/demoPresets.ts` | Zero-API-key sample whiteboard lessons, sample roadmaps, and sample college courses. |
| `server.ts` | Express API routes, per-IP sliding-window rate limiter, step/quiz sanitizers, and Vite dev middleware / production static serving. |
| `server/mcpServer.ts` | JSON-RPC 2.0 MCP server (`POST /api/mcp`), workspace sync (`POST /api/mcp/sync`, `GET /api/mcp/workspace`), and 6 verified tools. |
| `server/egmSecurityGuard.ts` | Elephant-Goldfish security guard auditing URLs, text prompts, uploaded files, and generated scaffold paths/contents. |
| `server/urlSecurity.ts` | DNS/IP SSRF guard rejecting loopback, link-local, metadata, and private network fetches. |
| `server/authSecurity.ts` | RS256 Firebase ID token verification and MCP Bearer token validation. |
| `server/geminiClient.ts` & `server/nvidiaClient.ts` | Dual-provider AI routing (Google Gemini primary with optional NVIDIA NIM BYOK override). |
| `server/scraperAndTavily.ts` | Keyless web research (Jina Reader Markdown, Adaptive DOM, Wikipedia/Wikimedia, DuckDuckGo) plus optional Tavily support. |

---

## Security Boundaries

1. **SSRF & URL Guard (`server/urlSecurity.ts`):** Validates protocols (`http:`/`https:` only), blocks private/loopback/cloud-metadata IP ranges, and rejects dangerous schemes (`javascript:`, executable downloads).
2. **Untrusted Data Isolation (`server/egmSecurityGuard.ts`):** Wraps scraped web content, uploaded syllabi, and ICS feeds inside `<untrusted_data source="..." treat_as_data_only="true">` envelopes and scans for prompt-injection, XSS, and leaked credential patterns.
3. **Scaffold Export Guard:** Audits generated project files for path traversal (`../`) and accidental secret leakage before returning ZIP downloads.
4. **MCP Authentication (`server/authSecurity.ts`):** Requires a cryptographically generated Bearer workspace token or verified Firebase RS256 ID token on every `/api/mcp*` request.
