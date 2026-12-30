# ARIA — Autonomous Intelligence

A TanStack Start and React local MVP for live web research, evidence validation, and AI-powered reporting.

## 🚀 Tech Stack

- **Framework**: [TanStack Start](https://tanstack.com/start/latest) - Full-stack React framework
- **Language**: TypeScript
- **UI Framework**: React 19
- **Routing**: TanStack React Router
- **State Management**: TanStack React Query
- **Styling**: Tailwind CSS with custom animations
- **Form Handling**: React Hook Form with Zod validation
- **Component Library**: Radix UI (comprehensive accessible components)
- **Database**: Supabase
- **Build Tool**: Vite
- **Charts**: Recharts
- **Icons**: Lucide React
- **Code Quality**: ESLint + Prettier

## 📋 Prerequisites

- Node.js 20+
- Bun

## 🛠️ Installation

```bash
bun install
Copy-Item .env.example .env.local
```

Add your Serper key and at least one report provider key (`GOOGLE_GEMINI_API_KEY` or `GROQ_API_KEY`) to `.env.local`. Never commit or share the file.

## 📚 Available Scripts

```bash
# Start development server
npm run dev

# Build for production
npm run build

# Build in development mode
npm run build:dev

# Preview production build
npm run preview

# Lint code
npm run lint

# Format code
npm run format
```

## 🏗️ Project Structure

```
ARIA-intelligence/
├── src/
│   ├── components/      # React UI, Recharts panels, and ARIA components
│   ├── routes/          # Pages and server API routes
│   └── lib/aria/        # Pipeline, evidence scoring, MaxShapley, QBAF, and evidential-fusion reasoning
├── .env.example         # Required server environment variables
├── package.json
└── vite.config.ts
```

## 🎨 UI Components

This project includes a complete set of Radix UI components:

- Accordion, Alert Dialog, Avatar
- Checkbox, Collapsible, Context Menu, Dialog
- Dropdown Menu, Hover Card, Label
- Menubar, Navigation Menu, Popover, Progress
- Radio Group, Scroll Area, Select, Separator
- Slider, Switch, Tabs, Toggle, Tooltip

All components are styled with Tailwind CSS for a consistent design system.

## 📦 Key Dependencies

### Core

- `@tanstack/react-start` - Full-stack framework
- `@tanstack/react-router` - Type-safe routing
- `@tanstack/react-query` - Server state management

### UI & Forms

- `@radix-ui/*` - Accessible component library
- `react-hook-form` - Flexible form handling
- `zod` - TypeScript-first schema validation
- `tailwindcss` - Utility-first CSS framework

### Data & Visualization

- `recharts` - Composable charting library
- `@supabase/supabase-js` - Database and auth

### Utilities

- `date-fns` - Date manipulation
- `lucide-react` - Icon library
- `class-variance-authority` - Component variants
- `sonner` - Toast notifications

## 🚀 Getting Started

1. **Start the development server**:

   ```bash
   npm run dev
   ```

2. **Open your browser**:
   - Navigate to `http://localhost:5173` (or the port shown in terminal)

## 🔧 Configuration

### TypeScript

- Configured with strict mode enabled
- Full type safety across the application

### Tailwind CSS

- Extended with custom animations and plugins
- Tailwind UI integration ready

### ESLint & Prettier

- Ensures code quality and consistency
- Run `npm run format` to auto-format code

## 🌐 Local MVP

```bash
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). Serper retrieves web results and a configured Gemini or Groq provider generates the report. If Serper rejects a query with HTTP 400, ARIA retries once with a simplified query. Report-provider requests have a 90-second timeout. Discord, Telegram, and GitHub delivery are optional integrations. For Telegram, create a bot with @BotFather, send it one message, then set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env.local`.

Evidence is canonicalized and deduplicated, ranked with corpus-aware BM25 retrieval, and fused across persona-weighted credibility, freshness, quality, and persona-fit experts using reciprocal-rank fusion. Final selection limits publisher concentration when alternatives are available. Secondary articles rewriting or attributing the same primary source (detected via 5-gram Jaccard similarity and attribution regexes) are collapsed with union-find clustering so each primary origin counts once toward evidence consensus. Student searches prioritize mechanisms, methods, replication, and scholarly sources; founder searches target customer complaints, product traction, pricing, and distribution; investor searches prioritize statutory filings, cash flows, valuation, and downside risk. Freshness decay follows each persona's horizon: tactical for founders, multi-year for students, and long-duration for investors. Ratings on each run train a pairwise preference ranker separately for each persona; its validated model is used on subsequent runs, while feedback remains in the current browser and is not shared across users. In addition to full-run ratings, ARIA surfaces the closest-scored (most uncertain) source pair per run as a one-click micro-prompt to accelerate local persona weight convergence with fewer clicks. Holdout accuracy is labeled as an early estimate until at least 10 pairs are evaluated. Research depth and persona also determine evidence targets and validation/retry thresholds. ARIA chooses searches one at a time, re-estimating information gain per Serper request from uncovered evidence angles, validation gaps, persona fit, and observed results of similar queries. A per-run negative retrieval frontier tracks dead-end queries (low credibility or zero novel root sources) and penalizes or skips near-duplicate paraphrases before spending additional Serper calls. This is a transparent scoring policy, not yet a trained contextual bandit, and it does not yet classify source disagreement. A deterministic numeric and year verifier checks cited figures against their cited source snippets (within ±1.5% tolerance for scaled values and exact match for years). It is an internal quality check; ARIA generates the report once and does not issue a second report-generation or numeric-repair request. Researcher retries for evidence gathering remain enabled. Report-validation warnings are not shown in the run page or event stream. Reports render as Markdown in the app. Use **Save as PDF** on a completed report, then choose **Save as PDF** in the browser print dialog; Discord delivery attaches the complete report as a `.md` file.

ARIA pairs generated reports with three deterministic AI/ML reasoning layers: **MaxShapley** exact $O(m \log m)$ cooperative game-theory attribution (with **bootstrap rank-stability intervals** over judge noise and closed-loop **`KL`-distilled persona weight learning**); a **Quantitative Bipolar Argumentation Framework (QBAF)** solved with damped gradual semantics so users can mute or flip sources live in the browser to contest verdicts without extra LLM calls; and **Jousselme- & chain-length-calibrated Yager evidential fusion** to separate active source **Conflict** from missing-evidence **Ignorance** while curbing multi-evidence overconfidence.

Netlify Drop is static-only and cannot run this app's server routes. Do not upload `.env.local` or put API keys in browser code. To host the live version publicly, use a server-capable deployment configured for TanStack Start server routes.

## 🧠 AI & ML Modules

- [MaxShapley attribution](https://arxiv.org/abs/2512.05958) — exact cooperative-source credit with bootstrap rank stability and KL persona distillation.
- [ArgRAG / QBAF](https://arxiv.org/abs/2508.20131) — contestable bipolar argumentation with live mute and polarity controls.
- [Evidential Graph Reasoning](https://arxiv.org/abs/2612.06456) — Yager evidential fusion for confirmed/refuted claims.
- [Calibrated Trust](https://arxiv.org/abs/2608.14617) — Jousselme redundancy and chain-length calibration for Dempster-Shafer-style evidence.

## 📖 Documentation

- [TanStack Start Docs](https://tanstack.com/start/latest)
- [TanStack Router Docs](https://tanstack.com/router/latest)
- [TanStack React Query Docs](https://tanstack.com/query/latest)
- [Radix UI Documentation](https://www.radix-ui.com/)
- [Tailwind CSS Documentation](https://tailwindcss.com/)

## 🤝 Contributing

1. Create a feature branch (`git checkout -b feature/amazing-feature`)
2. Commit your changes (`git commit -m 'Add amazing feature'`)
3. Push to the branch (`git push origin feature/amazing-feature`)
4. Open a Pull Request

## 📝 License

This project is private. Please contact the repository owner for licensing information.

## 👤 Author

- GitHub: [@YuvarajGML](https://github.com/YuvarajGML)

---

**Happy coding! 🎉**
