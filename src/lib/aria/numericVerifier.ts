export interface NumericMismatch {
  sentence: string;
  citedIndices: number[];
  unmatchedValues: string[];
  sourceSnippets: string[];
}

export interface NumericSentenceRepair {
  sentence: string;
  replacement: string;
}

interface NumericTuple {
  raw: string;
  value: number;
  scaled: number;
  unit: string;
  isYear: boolean;
}

export function verifyReportNumbers(
  reportMarkdown: string,
  sourcesByIndex: Record<number, { title: string; snippet: string; url: string }>,
): { verifiedCount: number; flagged: NumericMismatch[] } {
  const clean = reportMarkdown
    .replace(/^\s*```(?:markdown|md)?\s*\r?\n/i, "")
    .replace(/\r?\n```\s*$/, "");
  const sentences = clean
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => /\[(\d+)\]/.test(sentence));

  let verifiedCount = 0;
  const flagged: NumericMismatch[] = [];
  for (const sentence of sentences) {
    const citedIndices = Array.from(
      new Set(Array.from(sentence.matchAll(/\[(\d+)\]/g), (match) => Number(match[1]))),
    ).filter((index) => sourcesByIndex[index]);
    if (!citedIndices.length) continue;

    const sentenceNumbers = parseNumericTuples(sentence.replace(/\[\d+\]/g, " "));
    if (!sentenceNumbers.length) {
      verifiedCount++;
      continue;
    }
    const sourceText = citedIndices
      .map((index) => `${sourcesByIndex[index].title} ${sourcesByIndex[index].snippet}`)
      .join(" ");
    const sourceNumbers = parseNumericTuples(sourceText);
    const unmatchedValues: string[] = [];
    for (const claimed of sentenceNumbers) {
      const matched = sourceNumbers.some((actual) => matchesWithinTolerance(claimed, actual));
      if (!matched) unmatchedValues.push(claimed.raw);
    }
    if (unmatchedValues.length) {
      flagged.push({
        sentence,
        citedIndices,
        unmatchedValues: Array.from(new Set(unmatchedValues)),
        sourceSnippets: citedIndices.map(
          (index) => sourcesByIndex[index].snippet || sourcesByIndex[index].title,
        ),
      });
    } else {
      verifiedCount++;
    }
  }
  return { verifiedCount, flagged };
}

export function applyNumericSentenceRepairs(
  report: string,
  response: string,
  flagged: NumericMismatch[],
): { report: string; error?: string } {
  const normalized = response
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(normalized);
  } catch {
    return {
      report,
      error: "Numeric repair returned invalid JSON; original sentences were retained.",
    };
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !Array.isArray((parsed as { repairs?: unknown }).repairs)
  ) {
    return {
      report,
      error: "Numeric repair response had an invalid shape; original sentences were retained.",
    };
  }
  const allowedSentences = new Set(flagged.map((item) => item.sentence));
  let repairedReport = report;
  for (const repair of (parsed as { repairs: unknown[] }).repairs) {
    if (
      !repair ||
      typeof repair !== "object" ||
      typeof (repair as { sentence?: unknown }).sentence !== "string" ||
      typeof (repair as { replacement?: unknown }).replacement !== "string"
    ) {
      return {
        report,
        error:
          "Numeric repair response contained an invalid sentence; original report was retained.",
      };
    }
    const sentence = (repair as NumericSentenceRepair).sentence;
    const replacement = (repair as NumericSentenceRepair).replacement.trim();
    if (!allowedSentences.has(sentence) || !replacement || !repairedReport.includes(sentence)) {
      return {
        report,
        error: "Numeric repair did not match a flagged sentence; original report was retained.",
      };
    }
    repairedReport = repairedReport.replace(sentence, replacement);
  }
  if (repairedReport === report) {
    return {
      report,
      error: "Numeric repair did not provide a corrected sentence; original report was retained.",
    };
  }
  return { report: repairedReport };
}

const NUMERIC_REGEX =
  /[$€£₹]?\s*\d+(?:,\d{3})*(?:\.\d+)?(?:\s*(?:billion|million|thousand|[BMK]|bps|x|YoY|QoQ)|%)?/gi;

function parseNumericTuples(value: string): NumericTuple[] {
  const tuples: NumericTuple[] = [];
  for (const match of value.matchAll(NUMERIC_REGEX)) {
    const raw = match[0].trim();
    const suffixMatch = raw.match(
      /^([$€£₹])?\s*([\d,]+(?:\.\d+)?)\s*(%|billion|million|thousand|[BMK]|bps|x|YoY|QoQ)?$/i,
    );
    if (!suffixMatch) continue;
    const numeric = Number(suffixMatch[2].replace(/,/g, ""));
    if (!Number.isFinite(numeric)) continue;
    const suffix = (suffixMatch[3] ?? "").toLowerCase();
    let multiplier = 1;
    let unit = "";
    if (suffix === "thousand" || suffix === "k") {
      multiplier = 1_000;
      unit = "count";
    } else if (suffix === "million" || suffix === "m") {
      multiplier = 1_000_000;
      unit = "count";
    } else if (suffix === "billion" || suffix === "b") {
      multiplier = 1_000_000_000;
      unit = "count";
    } else if (suffix === "%") {
      unit = "percent";
    } else if (suffix === "bps") {
      unit = "bps";
    } else if (/^[$€£₹]/.test(raw)) {
      unit = "currency";
    } else {
      unit = "count";
    }
    const isYear =
      numeric >= 1990 &&
      numeric <= 2035 &&
      suffixMatch[1] === undefined &&
      suffixMatch[3] === undefined;
    tuples.push({ raw, value: numeric, scaled: numeric * multiplier, unit, isYear });
  }
  return tuples;
}

function matchesWithinTolerance(claimed: NumericTuple, actual: NumericTuple): boolean {
  if (claimed.isYear || actual.isYear) {
    return claimed.isYear && actual.isYear && claimed.value === actual.value;
  }
  if (claimed.unit !== actual.unit) return false;
  const denominator = Math.max(Math.abs(actual.scaled), 1e-9);
  return Math.abs(claimed.scaled - actual.scaled) / denominator <= 0.015;
}
