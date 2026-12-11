import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/aria/AppShell";
import { PERSONA_LIST } from "@/lib/aria/personas";

export const Route = createFileRoute("/personas")({
  component: Page,
});

function Page() {
  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Personas</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Each persona defines its research question, evidence standards, validation, report
            structure, and recommendations.
          </p>
        </div>
        <div className="grid md:grid-cols-2 gap-4">
          {PERSONA_LIST.map((p) => (
            <div key={p.id} className="rounded-xl border border-border bg-card/60 p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="font-bold text-lg">{p.label}</h3>
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  {p.id}
                </span>
              </div>
              <p className="text-sm text-primary mt-1">{p.tagline}</p>
              <div className="mt-4 rounded-lg border border-border bg-background/40 p-3">
                <FieldLabel>Research question</FieldLabel>
                <p className="text-sm leading-relaxed">{p.researchQuestion}</p>
              </div>
              <div className="mt-3">
                <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
                  System prompt
                </div>
                <p className="text-xs text-foreground/80 leading-relaxed">{p.systemPrompt}</p>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <ListBlock title="Preferred evidence" items={p.preferredEvidence} />
                <ListBlock title="Disfavored evidence" items={p.disfavoredEvidence} />
                <ListBlock
                  title="Preferred source domains"
                  items={p.sourceQualityPolicy.preferredDomains}
                />
                <ListBlock
                  title="Disfavored source domains"
                  items={p.sourceQualityPolicy.disfavoredDomains}
                />
                <ListBlock title="Persona-fit domains" items={p.fitDomains} />
                <ListBlock title="Initial search plan" items={p.searchPlan.initial} />
                <ListBlock title="Refined search plan" items={p.searchPlan.refined} />
                <ListBlock title="Validation checklist" items={p.validationChecklist} />
                <div>
                  <FieldLabel>Source-quality thresholds</FieldLabel>
                  <p className="text-xs text-foreground/80 leading-relaxed">
                    Evidence score ≥ {p.sourceQualityPolicy.minimumEvidenceScore}; authority ≥{" "}
                    {p.sourceQualityPolicy.minimumAuthority}; persona fit ≥{" "}
                    {p.sourceQualityPolicy.minimumPersonaFit}; at least{" "}
                    {p.sourceQualityPolicy.minimumPreferredSources} preferred source(s).
                  </p>
                </div>
                <div>
                  <FieldLabel>Report structure</FieldLabel>
                  <div className="flex flex-wrap gap-1.5">
                    {p.sections.map((section) => (
                      <span
                        key={section}
                        className="px-2 py-0.5 rounded text-[11px] bg-accent/40 border border-border"
                      >
                        {section}
                      </span>
                    ))}
                  </div>
                </div>
                <div>
                  <FieldLabel>Recommendation style</FieldLabel>
                  <p className="text-xs text-foreground/80 leading-relaxed">
                    {p.recommendationStyle}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}

function FieldLabel({ children }: { children: string }) {
  return (
    <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
      {children}
    </div>
  );
}

function ListBlock({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <FieldLabel>{title}</FieldLabel>
      <ul className="list-disc space-y-1 pl-4 text-xs text-foreground/80 leading-relaxed">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
