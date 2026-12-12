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
│   ├── components/      # React UI and ARIA components
│   ├── routes/          # Pages and server API routes
│   └── lib/aria/        # Research pipeline, connectors, and run state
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

Open the local URL printed by Vite (normally `http://localhost:5173`). Serper retrieves web results and Gemini 3.8 Flash generates the report. Discord and GitHub delivery are optional integrations.

Evidence is canonicalized and deduplicated, ranked with corpus-aware BM25 retrieval, and fused across persona-weighted credibility, freshness, quality, and persona-fit experts using reciprocal-rank fusion. Final selection limits publisher concentration when alternatives are available. Student searches target IEEE, ACM, arXiv, university, and research sources; founder searches target financial/business publications, company investor relations, and market sources; investor searches target filings and financial publications. Ratings on each run train a pairwise preference ranker separately for each persona; its validated model is used on subsequent runs, while feedback remains in the current browser and is not shared across users. Holdout accuracy is labeled as an early estimate until at least 10 pairs are evaluated. Research depth and persona also determine evidence targets and validation/retry thresholds. ARIA chooses searches one at a time, re-estimating information gain per Serper request from uncovered evidence angles, validation gaps, persona fit, and observed results of similar queries; its query and retry limits remain unchanged. This is a transparent scoring policy, not yet a trained contextual bandit, and it does not yet detect unsupported claims or classify source disagreement. Reports receive section, citation, and depth checks with one refinement pass. Reports render as Markdown in the app. Use **Save as PDF** on a completed report, then choose **Save as PDF** in the browser print dialog; Discord delivery attaches the complete report as a `.md` file.

Netlify Drop is static-only and cannot run this app's server routes. Do not upload `.env.local` or put API keys in browser code. To host the live version publicly, use a server-capable deployment configured for TanStack Start server routes.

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
