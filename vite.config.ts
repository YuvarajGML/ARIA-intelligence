// The helper installs the TanStack, React, Tailwind, and path-alias plugins.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { loadEnv } from "vite";

const SERVER_ENV_KEYS = [
  "SERPER_API_KEY",
  "GOOGLE_GEMINI_API_KEY",
  "GROQ_API_KEY",
  "GROQ_MODEL",
  "DISCORD_WEBHOOK_URL",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_CHAT_ID",
  "RESEND_API_KEY",
  "GITHUB_TOKEN",
];

const env = loadEnv("development", process.cwd(), "");
for (const key of SERVER_ENV_KEYS) {
  if (!process.env[key] && env[key]) process.env[key] = env[key];
}

export default defineConfig({
  cloudflare: false,
  tanstackStart: {
    server: { entry: "server" },
  },
});
