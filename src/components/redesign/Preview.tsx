import { useState } from "react";
import type { Run } from "@/lib/aria/types";
import { HomeScreen } from "./HomeScreen";
import { RunScreen } from "./RunScreen";

// Connects the two screens so navigation can be tried in the preview.
export function Preview({
  runs,
  start,
  rankingError,
}: {
  runs: Run[];
  start?: Run;
  rankingError?: boolean;
}) {
  const [open, setOpen] = useState(start);
  return open ? (
    <RunScreen key={open.id} run={open} onHome={() => setOpen(undefined)} />
  ) : (
    <HomeScreen runs={runs} rankingError={rankingError} onOpen={setOpen} />
  );
}
