import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { GraduationCap, LineChart, Rocket } from "lucide-react";
import { Shell } from "@/components/redesign/Shell";
import { PERSONAS } from "@/lib/aria/personas";

export const Route = createFileRoute("/personas")({
  head: () => ({ meta: [{ title: "Personas — ARIA" }] }),
  component: Page,
});

const LOOK = [
  { id: "student", icon: GraduationCap, tone: "violet" },
  { id: "founder", icon: Rocket, tone: "teal" },
  { id: "investor", icon: LineChart, tone: "amber" },
] as const;

function Page() {
  const navigate = useNavigate();
  return (
    <Shell page="personas" onNavigate={(to) => void navigate({ to })}>
      <header className="top">
        <div>
          <h1>Personas</h1>
          <p className="sub">Each persona searches, judges and writes differently.</p>
        </div>
      </header>
      <div className="cards">
        {LOOK.map(({ id, icon: Icon, tone }) => {
          const persona = PERSONAS[id];
          return (
            <section className="card flex flex-col gap-4" key={id}>
              <span className={`chip ${tone}`}>
                <Icon size={20} />
              </span>
              <div>
                <h2>{persona.label}</h2>
                <p className="sub">{persona.tagline}</p>
              </div>
              <p className="text-[15px]">{persona.researchQuestion}</p>
              <div>
                <div className="label">Looks for</div>
                <p className="meta">{persona.preferredEvidence.join(" · ")}</p>
              </div>
              <div>
                <div className="label">Avoids</div>
                <p className="meta">{persona.disfavoredEvidence.join(" · ")}</p>
              </div>
              <div>
                <div className="label">Report sections</div>
                <p className="meta">{persona.sections.join(" · ")}</p>
              </div>
              <button
                type="button"
                className="btn mt-auto justify-center"
                onClick={() => void navigate({ to: "/", search: { persona: id } })}
              >
                Research as {persona.label}
              </button>
            </section>
          );
        })}
      </div>
    </Shell>
  );
}
