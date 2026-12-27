# Self-Hosting & Local Development Guide

Run Owlet Studio locally in under 60 seconds or deploy it as a single Node.js / Bun full-stack service.

---

## Prerequisites

- **Node.js 22+** (or **Bun**)
- **npm** (or **bun**)
- *(Optional)* A **Google Gemini API key** (`GEMINI_API_KEY`) for live AI whiteboard lectures, roadmap generation, and vision OCR. Built-in sample lessons, sample roadmaps, and sample college syllabi work immediately with zero API keys.

---

## 1. Local Development

```bash
git clone https://github.com/prataykarali/owlet-studio.git
cd owlet-studio
npm install --legacy-peer-deps
cp .env.example .env
```

> **Note on Bun:** This repository also includes `bun.lock`. If you use Bun, run `bun install` followed by `bun run dev`.

Edit `.env` to add your API key (optional for demo mode):

```env
GEMINI_API_KEY="your-gemini-api-key"
APP_URL="http://localhost:3000"
```

Start the full-stack dev server (Express API + Vite middleware on port `3000`):

```bash
npm run dev
```

Open **http://localhost:3000** in your browser.

---

## 2. Environment Variables

All supported variables from `.env.example` and `server.ts`:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | For live AI | *(unset)* | Primary Google Gemini key (`@google/genai`) for whiteboard lectures, roadmaps, OCR, and URL reading. |
| `APP_URL` | Optional | *(unset)* | Public origin where Owlet Studio is hosted (used for links/metadata). |
| `PORT` | Optional | `3000` | HTTP port bound by Express (`0.0.0.0`). |
| `NVIDIA_API_KEY` | Optional | *(unset)* | Optional NVIDIA NIM API key fallback/override. Users can also supply a BYOK key per-browser via the **Configure API Keys** modal (`x-user-nvidia-key`). |
| `TAVILY_API_KEY` | Optional | *(unset)* | Optional Tavily Search API key. Leave unset to use 100% free built-in discovery (Jina Reader Markdown, Adaptive DOM, Wikipedia/Wikimedia, DuckDuckGo). |

---

## 3. Production Build & Start

Build the Vite frontend bundle into `dist/` and start the Express production server:

```bash
npm run build
npm run start
```

- `npm run build` runs `vite build` and copies `src/assets/` into `dist/src/assets/`.
- `npm run start` runs `NODE_ENV=production tsx server.ts`, serving `dist/` statically alongside all `/api/*` and `/api/mcp` routes.
- `npm run lint` runs TypeScript type-checking (`tsc --noEmit`).

---

## 4. Optional Firebase Auth & Firestore Cloud Sync

By default, Owlet Studio persists boards, student scratchpads, college courses, and roadmaps locally in `localStorage` (`ahaboard_workspace_v2`). No database or sign-in is required.

To enable cross-device Google Sign-In and Firestore sync:

1. Create a Firebase project with **Authentication (Google provider)** and **Cloud Firestore** enabled.
2. Replace `firebase-applet-config.json` with your Firebase web app configuration (`projectId`, `appId`, `apiKey`, `authDomain`, `firestoreDatabaseId`, etc.).
3. Deploy the included `firestore.rules` to your Firestore database.
4. Backend Firebase token verification (`server/authSecurity.ts`) automatically reads `projectId` from `firebase-applet-config.json` and verifies RS256 ID tokens against Google's public x509 certificates.

---

## 5. Verification Commands

```bash
# TypeScript type check
npm run lint

# Production bundle build
npm run build

# Server security & scraper unit tests
npx tsx --test server/*.test.ts
```
