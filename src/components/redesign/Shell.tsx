import { Aperture, Home } from "lucide-react";
import type { AnchorHTMLAttributes, ReactNode } from "react";

/** A real link that navigates in-app on a plain click and still opens in new tabs. */
export function AppLink({
  onNavigate,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; onNavigate: () => void }) {
  return (
    <a
      {...props}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onNavigate();
      }}
    />
  );
}

export function Shell({
  page,
  onHome,
  children,
}: {
  page: "home" | "run";
  onHome: () => void;
  children: ReactNode;
}) {
  return (
    <div className="ax">
      <nav className="rail" aria-label="Main">
        <AppLink href="/" onNavigate={onHome} className="logo" aria-label="ARIA home">
          <Aperture size={26} />
        </AppLink>
        <AppLink
          href="/"
          onNavigate={onHome}
          aria-label="Home"
          aria-current={page === "home" ? "page" : undefined}
        >
          <Home size={20} />
        </AppLink>
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
