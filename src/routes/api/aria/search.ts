import { createFileRoute } from "@tanstack/react-router";
import { SearchConnectorError, serperSearch } from "@/lib/aria/connectors";

export const Route = createFileRoute("/api/aria/search")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: { q?: unknown; num?: unknown };
        try {
          const parsed: unknown = await request.json();
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return Response.json({ error: "Request body must be a JSON object." }, { status: 400 });
          }
          body = parsed as { q?: unknown; num?: unknown };
        } catch {
          return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
        }
        if (typeof body.q !== "string" || !body.q.trim()) {
          return Response.json({ error: "A non-empty q string is required." }, { status: 400 });
        }
        const num = body.num ?? 8;
        if (typeof num !== "number" || !Number.isInteger(num) || num < 1 || num > 20) {
          return Response.json({ error: "num must be an integer from 1 to 20." }, { status: 400 });
        }
        try {
          const results = await serperSearch(body.q.trim(), num);
          return Response.json({ results });
        } catch (error) {
          if (error instanceof SearchConnectorError) {
            return Response.json({ error: error.message }, { status: error.status });
          }
          throw error;
        }
      },
    },
  },
});
