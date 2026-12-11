import type { PersonaId } from "./types";
import { PERSONAS } from "./personas.ts";

export interface ReportValidationResult {
  passed: boolean;
  issues: string[];
  wordCount: number;
}

export function validateReportDraft(
  report: string,
  sections: string[],
  persona: PersonaId,
  depth: number,
  sourceCount: number,
): ReportValidationResult {
  const cleanReport = report
    .replace(/^\s*```(?:markdown|md)?\s*\r?\n/i, "")
    .replace(/\r?\n```\s*$/, "");
  const headings = Array.from(cleanReport.matchAll(/^#{1,6}\s+(.+)$/gm), (match) => ({
    title: normalizeHeading(match[1]),
    index: match.index ?? 0,
  }));
  const issues: string[] = [];

  const sectionHeadings: number[] = [];
  for (const section of sections) {
    const required = normalizeHeading(section);
    const heading = headings.find(
      (candidate) => candidate.title === required || candidate.title.startsWith(`${required} `),
    );
    if (!heading) {
      issues.push(`Missing required section heading: ${section}`);
    } else {
      sectionHeadings.push(heading.index);
    }
  }
  if (
    sectionHeadings.some((index, position) => position > 0 && index < sectionHeadings[position - 1])
  ) {
    issues.push("Required report sections are not in the requested order.");
  }
  if (!headings.some((heading) => heading.title === "sources")) {
    issues.push('Missing the final "Sources" heading.');
  }

  const sourcesHeading = headings.find((heading) => heading.title === "sources");
  const reportBody = sourcesHeading ? cleanReport.slice(0, sourcesHeading.index) : cleanReport;
  const sourcesList = sourcesHeading ? cleanReport.slice(sourcesHeading.index) : "";
  const sourceEntries = Array.from(sourcesList.matchAll(/^\s*(?:[-*]\s*)?(?:\[\d+\]|\d+[.)])/gm));
  if (sourceCount > 0 && sourceEntries.length === 0) {
    issues.push("Add source entries with titles and URLs to the Sources section.");
  }
  const bodyCitations = Array.from(reportBody.matchAll(/\[(\d+)\]/g), (match) => Number(match[1]));
  const invalidCitations = Array.from(
    new Set(bodyCitations.filter((number) => number < 1 || number > sourceCount)),
  );
  if (sourceCount > 0 && bodyCitations.length === 0) {
    issues.push("Add inline numeric citations to factual claims.");
  }
  if (invalidCitations.length > 0) {
    issues.push(`Citations reference unavailable source numbers: ${invalidCitations.join(", ")}.`);
  }

  const wordCount = (cleanReport.match(/\b[\p{L}\p{N}][\p{L}\p{N}'’-]*\b/gu) ?? []).length;
  const safeDepth = Number.isFinite(depth) ? Math.max(1, Math.min(5, Math.trunc(depth))) : 3;
  const wordBudget = PERSONAS[persona].reportWordBudget;
  const minimumWords = Math.ceil(((wordBudget.base + safeDepth * wordBudget.perDepth) * 45) / 100);
  if (wordCount < minimumWords) {
    issues.push(`Report is too short for depth ${depth}: ${wordCount}/${minimumWords} words.`);
  }

  return { passed: issues.length === 0, issues, wordCount };
}

function normalizeHeading(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/^\s*\d+[.)]\s*/, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
