import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/aria/settings")({
  server: {
    handlers: {
      GET: async () => {
        const names = [
          "SERPER_API_KEY",
          "GOOGLE_GEMINI_API_KEY",
          "GROQ_API_KEY",
          "DISCORD_WEBHOOK_URL",
          "TELEGRAM_BOT_TOKEN",
          "TELEGRAM_CHAT_ID",
          "GITHUB_TOKEN",
        ];
        const status: Record<string, boolean> = {};
        for (const n of names) status[n] = !!process.env[n];
        return Response.json({ status, backend: "local" });
      },
    },
  },
});
