import { Aperture, Home } from "lucide-react";
import type { ReactNode } from "react";
import "../../styles.css";
import "./redesign.css";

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
        <button type="button" className="logo" aria-label="ARIA home" onClick={onHome}>
          <Aperture size={26} />
        </button>
        <button
          type="button"
          aria-label="Home"
          aria-current={page === "home" ? "page" : undefined}
          onClick={onHome}
        >
          <Home size={20} />
        </button>
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
