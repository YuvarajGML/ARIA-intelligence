import { PERSONAS } from "./personas.ts";
import type { PersonaId } from "./types";

export function buildSubQueries(
  topic: string,
  depth: number,
  refined: boolean,
  persona: PersonaId = "custom",
  retryFocus: string[] = [],
): string[] {
  const queryCount = Number.isFinite(depth) ? Math.max(1, Math.min(5, Math.trunc(depth))) : 3;
  const templates = refined
    ? PERSONAS[persona].searchPlan.refined
    : PERSONAS[persona].searchPlan.initial;
  const focus = retryFocus.length > 0 ? retryFocus : [];

  return templates.slice(0, queryCount).map((template, index) => {
    const query = template.replace(/\{topic\}/g, () => topic);
    const retryAngle = refined && focus.length > 0 ? focus[index % focus.length] : "";
    return retryAngle ? `${query} ${retryAngle}` : query;
  });
}
