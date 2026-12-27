<div align="center">

<a href="https://owlet-studio.ai.studio/">
  <img src="public/owlet-logo.svg" alt="Owlet Studio — Interactive AI Whiteboard Tutor" width="380" />
</a>

### Interactive AI whiteboard tutor with live quizzes, separate student scratchpad, guided project roadmaps, college syllabus tools, and VS Code MCP bridge.

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-ffca5c?style=for-the-badge" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/TypeScript-5%2B-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=111827" alt="React 19" />
  <img src="https://img.shields.io/badge/MCP-JSON--RPC%202.0-5CE1E6?style=for-the-badge" alt="MCP Server" />
  <a href="https://owlet-studio.ai.studio/"><img src="https://img.shields.io/badge/Live%20Demo-owlet--studio.ai.studio-6EE7B7?style=for-the-badge" alt="Live Demo" /></a>
</p>

<p>
  <a href="https://owlet-studio.ai.studio/"><strong>Try Live Demo</strong></a>
  &nbsp;·&nbsp;
  <a href="#-60-second-quick-start"><strong>Quick Start</strong></a>
  &nbsp;·&nbsp;
  <a href="docs/MCP-GUIDE.md"><strong>MCP Server Guide</strong></a>
  &nbsp;·&nbsp;
  <a href="docs/SELF-HOSTING.md"><strong>Self-Hosting</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/prataykarali/owlet-studio/stargazers"><strong>Star this Repo</strong></a>
</p>

</div>

---

## Real-Use App Showcase

> Every screenshot below is captured directly from the running Owlet Studio application.

### 1. Interactive AI Whiteboard Tutor & Separate Student Scratchpad
Draws 1400×840 step-by-step diagrams, pixel grids, equations, and handwritten notes live while neural voice narration pauses automatically for interactive A/B/C/D MCQ checkpoints. Switch to the **Scratchpad** tab anytime to sketch your own notes without overwriting the tutor's board.

![Owlet Studio Interactive AI Whiteboard Tutor](public/screenshots/whiteboard-tutor.png)

### 2. Home Studio Composer (Topic · Exam Prep · Socratic Homework)
Launch a visual lecture in under 15 seconds across 7 languages, attach PDFs/images for OCR, choose lecture depth (`10–15m`, `16–25m`, or `30–40m`), or click **Sample Board** to try the whiteboard immediately with zero API keys.

![Owlet Studio Home Composer](public/screenshots/home-studio.png)

### 3. Guided Project Roadmaps & College Syllabus MCP Hub

| Guided Project & Course Roadmaps | College Syllabus, Deadlines & MCP Hub |
| :---: | :---: |
| ![Owlet Studio Roadmaps Studio](public/screenshots/roadmaps-studio.png) | ![Owlet Studio College MCP Hub](public/screenshots/college-mcp.png) |
| Build single side projects or multi-course roadmaps with daily pacing quotas, starter ZIP scaffolds, and one-click whiteboard explanations. | Import PDFs, public course URLs, `.ics` calendars, or Moodle courses — audited by Elephant-Goldfish Guard before launching Exam Cram boards. |

---

## Why Owlet Studio?

| Capability | Owlet Studio | Plain Chat Tutor | Static Course Sites |
| --- | :---: | :---: | :---: |
| **Live 1400×840 Drawn Whiteboard + Neural Voice** | ✅ | ❌ | ❌ |
| **Live Stopwatch & Timed MCQ Checkpoints** | ✅ | ❌ | ⚠️ Static |
| **Separate Student Scratchpad (Per Lesson)** | ✅ | ❌ | ❌ |
| **Guided Project & Course Roadmaps + ZIP Scaffolds** | ✅ | ❌ | ⚠️ Fixed tracks |
| **College Syllabus / PDF / `.ics` / Moodle Importer** | ✅ | ⚠️ Manual paste | ❌ |
| **Built-In VS Code / Cursor / Claude MCP Server (6 Tools)** | ✅ | ❌ | ❌ |
| **Zero-Signup Built-In Demo + LocalStorage + Optional Cloud Sync** | ✅ | ❌ | ❌ |
| **Elephant-Goldfish SSRF & Prompt-Injection Guard** | ✅ | ❌ | N/A |

---

## ⚡ 60-Second Quick Start

Run Owlet Studio locally with **Node.js 22+** (or **Bun**):

```bash
git clone https://github.com/prataykarali/owlet-studio.git
cd owlet-studio
npm install --legacy-peer-deps
cp .env.example .env
npm run dev
```

Open **[http://localhost:3000](http://localhost:3000)** in your browser.

- **Zero API Keys Needed for Demo Mode:** Click **Sample Board**, open **Roadmaps**, or click **Load Sample Courses** in **College MCP** immediately.
- **Live AI Generation:** Add your `GEMINI_API_KEY` to `.env` (or bring your own `NVIDIA_API_KEY` / `TAVILY_API_KEY` via the in-app **Configure API Keys** modal).
- **Using Bun?** Run `bun install && bun run dev`.

See **[docs/SELF-HOSTING.md](docs/SELF-HOSTING.md)** for production builds (`npm run build && npm run start`) and optional Firebase Auth/Firestore cloud sync.

---

## 🔌 Verified MCP Server (`POST /api/mcp`)

Owlet Studio includes a native **JSON-RPC 2.0 Model Context Protocol (MCP)** server (`server/mcpServer.ts`) so **VS Code**, **Cursor**, and **Claude Desktop** can connect directly to your learning workspace:

| MCP Tool | Category | What It Does |
| --- | --- | --- |
| `get_today_milestone` | `roadmap` | Fetches your next active roadmap milestone, daily pacing quota, coding tasks, and study links. |
| `complete_roadmap_milestone` | `roadmap` | Marks a milestone completed from your IDE with reflection/troubleshooting notes. |
| `explain_concept_on_board` | `whiteboard` | Queues a visual whiteboard explanation (with optional code context) directly onto your board. |
| `get_college_deadlines` | `college` | Lists upcoming exams, labs, assignments, and exam traps across synced college courses. |
| `scrape_college_syllabus` | `college` | Crawls a public syllabus/course URL to Markdown via built-in Jina Reader + Adaptive DOM (SSRF-guarded). |
| `discover_study_resources` | `roadmap` | Searches DuckDuckGo, Wikipedia, Wikimedia (or optional Tavily) for tutorials and docs. |

👉 **Read the full copy-paste VS Code, Cursor & Claude Desktop setup in [docs/MCP-GUIDE.md](docs/MCP-GUIDE.md).**

---

## 📚 Documentation & AI-Agent Discovery

- **[MCP Server & IDE Integration Guide](docs/MCP-GUIDE.md)** — Endpoints, Bearer/Firebase auth, tool schemas, and client configs.
- **[Self-Hosting & Local Development Guide](docs/SELF-HOSTING.md)** — `.env` variables, BYOK providers, production start, and Firebase sync.
- **[Architecture Overview](docs/ARCHITECTURE.md)** — Full-stack React 19 + Vite 8 + Express + Elephant-Goldfish security guard layout.
- **[`public/llms.txt`](public/llms.txt) & [`public/llms-full.txt`](public/llms-full.txt)** — Machine-readable llmstxt.org specs for AI search engines and coding agents.

---

## 🤝 Contributing

Contributions, bug reports, new whiteboard primitives, and MCP tool ideas are welcome!

1. Fork the repository and create a feature branch (`git checkout -b feat/your-idea`).
2. Verify changes locally:
   ```bash
   npm run lint
   npm run build
   npx tsx --test server/*.test.ts
   ```
3. Open a Pull Request using the repository PR template.

---

## 📄 License

Distributed under the **[MIT License](LICENSE)**.

---

<div align="center">

**If Owlet Studio helps you learn faster or build better projects, please consider giving it a ⭐ on GitHub!**

<a href="https://github.com/prataykarali/owlet-studio">
  <img src="https://img.shields.io/github/stars/prataykarali/owlet-studio?style=social" alt="Star Owlet Studio on GitHub" />
</a>

</div>
