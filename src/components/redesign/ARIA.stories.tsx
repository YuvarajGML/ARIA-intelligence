import { Preview } from "./Preview";
import { runs } from "./sample";

export default { title: "ARIA redesign" };

export const Home = { render: () => <Preview runs={runs} /> };
export const HomeEmpty = { render: () => <Preview runs={[]} /> };
export const HomeRankingError = { render: () => <Preview runs={runs} rankingError /> };
export const RunLive = { render: () => <Preview runs={runs} start={runs[0]} /> };
export const RunCompleted = { render: () => <Preview runs={runs} start={runs[1]} /> };
export const RunFailed = { render: () => <Preview runs={runs} start={runs[2]} /> };
