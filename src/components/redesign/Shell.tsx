import { Aperture, FileText, Home, Settings, Users } from "lucide-react";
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

export type Section = "/" | "/reports" | "/personas" | "/settings";

const SECTIONS: { href: Section; label: string; icon: typeof Home }[] = [
  { href: "/", label: "Home", icon: Home },
  { href: "/reports", label: "Reports", icon: FileText },
  { href: "/personas", label: "Personas", icon: Users },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Shell({
  page,
  onHome,
  onNavigate = (href) => window.location.assign(href),
  children,
}: {
  /** A run page belongs to Reports. */
  page: "home" | "run" | "reports" | "personas" | "settings";
  onHome?: () => void;
  onNavigate?: (href: Section) => void;
  children: ReactNode;
}) {
  const current = {
    home: "/",
    run: "/reports",
    reports: "/reports",
    personas: "/personas",
    settings: "/settings",
  }[page];
  const go = (href: Section) => (href === "/" && onHome ? onHome() : onNavigate(href));
  return (
    <div className="ax">
      <nav className="rail" aria-label="Main">
        <AppLink href="/" onNavigate={() => go("/")} className="logo" aria-label="ARIA home">
          <Aperture size={26} />
        </AppLink>
        {SECTIONS.map(({ href, label, icon: Icon }) => (
          <AppLink
            key={href}
            href={href}
            onNavigate={() => go(href)}
            className={href === "/settings" ? "rail-end" : undefined}
            aria-label={label}
            title={label}
            aria-current={current === href ? "page" : undefined}
          >
            <Icon size={28} />
          </AppLink>
        ))}
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
