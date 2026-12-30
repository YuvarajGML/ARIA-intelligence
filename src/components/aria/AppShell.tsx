import { Link, Outlet } from "@tanstack/react-router";
import { Brain } from "lucide-react";
import { ReactNode } from "react";

export function AppShell({ children }: { children?: ReactNode }) {
  return (
    <div className="dark min-h-screen bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-[1200px] items-center px-5 py-4 lg:px-8">
          <Link to="/" className="flex items-center gap-3 text-foreground" aria-label="ARIA home">
            <span className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-card">
              <Brain className="h-4 w-4 text-primary" aria-hidden="true" />
            </span>
            <span>
              <span className="block text-base font-semibold leading-none tracking-tight">ARIA</span>
              <span className="mt-1 block text-[11px] leading-none text-muted-foreground">
                Autonomous intelligence
              </span>
            </span>
          </Link>
        </div>
      </header>
      <main className="mx-auto min-w-0 max-w-[1200px] px-5 py-8 lg:px-8">
        {children ?? <Outlet />}
      </main>
    </div>
  );
}
