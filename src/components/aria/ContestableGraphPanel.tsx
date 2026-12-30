import { useMemo, useState } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { solveQBAF, type QBAFGraph } from "@/lib/aria/qbaf";

export function ContestableGraphPanel({ graph }: { graph: QBAFGraph }) {
  const [draft, setDraft] = useState<QBAFGraph>(() => ({
    ...graph,
    nodes: graph.nodes.map((node) => ({ ...node })),
    edges: graph.edges.map((edge) => ({ ...edge })),
  }));
  const result = useMemo(() => solveQBAF(draft), [draft]);

  function setMuted(sourceId: string, muted: boolean) {
    setDraft((current) => ({
      ...current,
      nodes: current.nodes.map((node) => (node.id === sourceId ? { ...node, muted } : node)),
    }));
  }

  function flipPolarity(sourceId: string) {
    setDraft((current) => ({
      ...current,
      edges: current.edges.map((edge) =>
        edge.from === sourceId
          ? {
              ...edge,
              polarity: edge.polarity === "support" ? "attack" : "support",
            }
          : edge,
      ),
    }));
  }

  const evidenceNodes = draft.nodes.filter((node) => node.kind === "evidence");
  const claim = draft.nodes.find((node) => node.id === draft.claimId);

  return (
    <div className="rounded-xl border border-border bg-card/60 p-4">
      <div className="mb-3">
        <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
          Contestable argument graph
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Changes recompute locally without another LLM call.
        </p>
      </div>
      {claim && (
        <div className="mb-3 rounded-lg border border-border p-3">
          <div className="flex items-center justify-between gap-3">
            <span className="line-clamp-2 text-sm font-medium">{claim.label}</span>
            <span
              className={
                result.verdict === "accepted"
                  ? "text-success"
                  : result.verdict === "rejected"
                    ? "text-destructive"
                    : "text-warn"
              }
            >
              {result.verdict} · {(result.strengths[claim.id] * 100).toFixed(0)}%
            </span>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{result.explanation}</p>
        </div>
      )}
      <Accordion type="single" collapsible>
        <AccordionItem value="sources">
          <AccordionTrigger>Evidence controls ({evidenceNodes.length})</AccordionTrigger>
          <AccordionContent>
            <div className="space-y-2">
              {evidenceNodes.map((node) => {
                const edge = draft.edges.find((candidate) => candidate.from === node.id);
                return (
                  <div
                    key={node.id}
                    className="flex items-center gap-3 rounded-md border border-border p-2"
                  >
                    <Switch
                      checked={!node.muted}
                      onCheckedChange={(checked) => setMuted(node.id, !checked)}
                      aria-label={`${node.muted ? "Unmute" : "Mute"} ${node.label}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium">{node.label}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {edge?.polarity ?? "support"} · {node.domain ?? "source"}
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => flipPolarity(node.id)}
                    >
                      Flip
                    </Button>
                  </div>
                );
              })}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}
