import type { Delivery } from "@/lib/aria/types";
import {
  Mail,
  MessageSquare,
  FileText,
  Github,
  Send,
  ExternalLink,
  AlertCircle,
} from "lucide-react";

const ICON = {
  email: Mail,
  discord: MessageSquare,
  telegram: Send,
  notion: FileText,
  github: Github,
} as const;

export function DeliveryChips({ deliveries }: { deliveries: Delivery[] }) {
  if (deliveries.length === 0) return null;
  return (
    <div className="border-b border-border py-5">
      <div className="mb-3 text-[13px] text-muted-foreground">Delivery</div>
      <div className="space-y-2">
        {deliveries.map((d) => {
          const Icon = ICON[d.channel];
          const ok = d.status === "sent";
          return (
            <div key={d.id} className="flex items-center gap-3 py-2">
              <Icon className={`h-4 w-4 ${ok ? "text-success" : "text-destructive"}`} />
              <div className="flex-1 min-w-0">
                <div className="text-sm capitalize">{d.channel}</div>
                <div className="truncate text-[13px] text-muted-foreground">
                  {d.target ?? "—"} {d.detail && `· ${d.detail}`}
                </div>
              </div>
              {ok && d.target?.startsWith("http") && (
                <a href={d.target} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-primary">
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              {!ok && <AlertCircle className="h-3.5 w-3.5 text-destructive" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
