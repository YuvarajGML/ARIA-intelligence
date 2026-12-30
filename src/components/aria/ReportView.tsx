import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MarginPair } from "@/lib/aria/activeMargin";

export function ReportView({
  markdown,
  streaming = false,
  marginPair,
  onMarginChoice,
  onMarginSkip,
  failedVerdict = false,
}: {
  markdown: string;
  streaming?: boolean;
  marginPair?: MarginPair | null;
  onMarginChoice?: (winner: "a" | "b") => void;
  onMarginSkip?: () => void;
  failedVerdict?: boolean;
}) {
  const parsedMarkdown = markdown
    .replace(/^\s*```(?:markdown|md)?\s*\r?\n/i, "")
    .replace(/\r?\n```\s*$/, "");

  return (
    <div className="aria-report-print-root rounded-md border border-border bg-card p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="text-[13px] text-muted-foreground">
          {streaming ? "Writing report…" : "Report"}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!parsedMarkdown || streaming}
          onClick={() => window.print()}
          aria-label="Print report or save it as a PDF"
          title="Choose Save as PDF in your browser's print dialog"
          className="aria-report-print-controls"
        >
          <Download />
          Save as PDF
        </Button>
      </div>
      {failedVerdict && parsedMarkdown && (
        <p className="mb-4 border-l-2 border-destructive pl-3 text-[15px] text-destructive">
          The critic did not pass this run. Check the evidence before relying on it.
        </p>
      )}
      {!streaming && marginPair && onMarginChoice && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 p-2 text-xs">
          <span className="mr-1 font-medium">
            Quick tune: which source is stronger for this topic?
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => onMarginChoice("a")}>
            {marginPair.sourceA.domain}
          </Button>
          <span className="text-muted-foreground">·</span>
          <Button type="button" variant="outline" size="sm" onClick={() => onMarginChoice("b")}>
            {marginPair.sourceB.domain}
          </Button>
          {onMarginSkip && (
            <Button type="button" variant="ghost" size="sm" onClick={onMarginSkip}>
              Skip
            </Button>
          )}
        </div>
      )}
      {parsedMarkdown ? (
        <div className="aria-report mx-auto max-w-[68ch] break-words text-[18px] leading-[1.7] text-foreground">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              h1: ({ children }) => (
                <h1 className="mb-3 mt-5 text-xl font-bold tracking-tight first:mt-0">
                  {children}
                </h1>
              ),
              h2: ({ children }) => (
                <h2 className="mb-2 mt-5 text-xl font-semibold tracking-tight">{children}</h2>
              ),
              h3: ({ children }) => (
                <h3 className="mb-2 mt-4 text-base font-semibold">{children}</h3>
              ),
              p: ({ children }) => <p className="my-3">{children}</p>,
              ul: ({ children }) => <ul className="my-3 list-disc space-y-1 pl-6">{children}</ul>,
              ol: ({ children }) => (
                <ol className="my-3 list-decimal space-y-1 pl-6">{children}</ol>
              ),
              li: ({ children }) => <li className="pl-1">{children}</li>,
              a: ({ href, children }) => (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary underline underline-offset-2"
                >
                  {children}
                </a>
              ),
              blockquote: ({ children }) => (
                <blockquote className="my-3 border-l-2 border-primary/50 pl-4 text-muted-foreground">
                  {children}
                </blockquote>
              ),
              pre: ({ children }) => (
                <pre className="my-3 overflow-x-auto rounded-md border border-border bg-background/70 p-3 text-xs">
                  {children}
                </pre>
              ),
              code: ({ children }) => (
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">
                  {children}
                </code>
              ),
              table: ({ children }) => (
                <div className="my-3 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">{children}</table>
                </div>
              ),
              th: ({ children }) => (
                <th className="border border-border bg-muted px-2 py-1 font-semibold">
                  {children}
                </th>
              ),
              td: ({ children }) => (
                <td className="border border-border px-2 py-1 align-top">{children}</td>
              ),
            }}
          >
            {parsedMarkdown}
          </ReactMarkdown>
          {streaming && (
            <span
              aria-label="Report is still streaming"
              className="ml-0.5 inline-block h-4 w-2 bg-primary/70 align-middle"
            />
          )}
        </div>
      ) : (
        <div className="text-sm text-muted-foreground">
          {streaming ? "The report will appear here." : "This run failed before a report was written. See Activity for the reason."}
        </div>
      )}
    </div>
  );
}
