# ClickUp Full-Stack Application

A full-stack ClickUp workspace application and marketing website running together on a single Next.js 15 server (`http://localhost:3000`), backed by Supabase (Auth, PostgreSQL, Row-Level Security, Realtime, and Storage).

## Features

- **Unified Marketing Site & App**: Full marketing website at `/` seamlessly connected to `/login`, `/signup`, authenticated workspace routes, and session-safe logout back to `/`.
- **Workspace Hierarchy & Tasks**: Workspaces, Spaces, Folders, Lists, Tasks, Subtasks, Checklists, Comments, Attachments, Dependencies, Priorities, Tags, Custom Fields, and Reminders.
- **8 Task Views**: List, Board, Calendar, Gantt, Table, Timeline, Workload, and Team views with saved views and filters.
- **Collaboration & Productivity Modules**: Home, Inbox, My Tasks, Docs (TipTap + Yjs), Chat, Whiteboards, Dashboards, Automations, Forms, Goals, Sprints, Timesheets, Planner, Teams, Clips, Meetings, Mind Maps, Sheets, and AI Assistant.
- **Modern UX & Security**: Light and Dark themes, Global Command Center (`Ctrl+K`), responsive desktop/mobile layouts, Realtime updates, and Postgres RLS policies across all workspace data.

## Tech Stack

- **Frontend**: Next.js 15, React 18, TypeScript, Tailwind CSS, Lucide Icons, Radix UI
- **State & Data**: TanStack React Query, TanStack React Table, React Hook Form, Yup
- **Rich Modules**: TipTap + Yjs (Docs), Recharts + React Grid Layout (Dashboards), `@dnd-kit` (Drag & Drop)
- **Backend**: Supabase (`@supabase/ssr`, `@supabase/supabase-js`, PostgreSQL migrations `0001`–`0040`, RLS, Realtime, Storage)
- **Testing**: Jest, Testing Library, Playwright

---

## Prerequisites

- **Node.js** 18+ (Node.js 20+ recommended) and **npm**
- **Git**
- A **Supabase** project (with Email authentication enabled)

---

## 1. Clone the Repository

Use `--depth 1` for a shallow clone to keep disk usage as low as possible.

**Windows (PowerShell / CMD):**

```powershell
git clone -c core.longpaths=true --depth 1 https://github.com/MIbrahim-2004/Clickup_Complete_v1.git
cd Clickup_Complete_v1
```

**macOS / Linux:**

```bash
git clone --depth 1 https://github.com/MIbrahim-2004/Clickup_Complete_v1.git
cd Clickup_Complete_v1
```

---

## 2. Configure Environment Variables

Create a `.env.local` (or `.env`) file in the project root:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
DATABASE_URL=postgresql://postgres:your-password@db.your-project-ref.supabase.co:5432/postgres

# Optional (for outbound invitation/notification emails via /api/send-email)
EMAIL_FROM=you@example.com
PASS=your-smtp-app-password
```

In your Supabase Dashboard under **Authentication -> URL Configuration**, add these redirect URLs:

```text
http://localhost:3000/auth/callback
http://localhost:3000/auth/confirm
```

---

## 3. Install Dependencies & Apply Database Migrations

```bash
npm install
npm run db:migrate
npm run db:migrate:check
```

---

## 4. Run in Low Disk Space Mode (Recommended)

For the smallest disk footprint while running locally or for demos, build with `build:slim` (which automatically deletes `.next/cache`) and prune dev-only packages before starting the production server:

```bash
npm run build:slim
npm prune --omit=dev
npm run start
```

Open **http://localhost:3000** in your browser.

- `npm run build:slim` builds the production app in low-memory stages and removes `.next/cache`.
- `npm prune --omit=dev` removes build/test-only packages (`typescript`, `eslint`, `jest`, `playwright-core`, etc.), saving ~280 MB of disk space while keeping the production server running with zero runtime disk growth.
- If you want to develop or run tests again later, simply run `npm install` to restore dev dependencies.

---

## 5. Run in Development Mode

```bash
npm run dev
```

Open **http://localhost:3000** in your browser.

---

## Useful Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js development server on `http://localhost:3000` |
| `npm run build` | Build the production bundle with memory-safe staged compilation |
| `npm run build:slim` | Production build + automatic removal of `.next/cache` for low disk space |
| `npm run start` | Start the production server on `http://localhost:3000` |
| `npm run db:migrate` | Apply all SQL migrations in `supabase/migrations/` |
| `npm run db:migrate:check` | Verify all migrations are applied and unchanged |
| `npm run db:verify` | Run live Supabase Auth, RLS, and CRUD verification |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run test` | Run Jest unit tests |
| `npm run test:e2e` | Run Playwright end-to-end browser tests |
