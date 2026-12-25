// Checks each product once and adds the answer to history.json, which the
// workflow keeps as a release file (no commits). Read by upmanyu-portfolio.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const KEEP_DAYS = 90;
const KEEP_DEPLOYS = 40;
const FLOWDESK_EVERY_MS = 6 * 3600_000;

const TARGETS = [
  // Home page, not /api/health: a health call every 15 minutes would keep its free database awake all day.
  { name: "FlowDesk", url: "https://useflowdesk.vercel.app/" },
  // Only in the hours ping.yml keeps it awake. Asleep at night is by design, not downtime.
  { name: "Sentrix", url: "https://sentrix-api-38xn.onrender.com/health/live", hours: [2, 19] },
  { name: "TermViewer", url: "https://termviewer-api.vercel.app/api/v1/analyze/health" },
  { name: "FunFibe", url: "https://funfibe.onrender.com/healthz", commit: (b) => b?.commit },
  { name: "Investin", url: "https://investin-theta.vercel.app/" },
];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function ask(url, fetcher = fetch) {
  const start = Date.now();
  try {
    const res = await fetcher(url, { redirect: "follow", signal: AbortSignal.timeout(30_000) });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* a web page */ }
    return { ok: res.status === 200, ms: Date.now() - start, body };
  } catch {
    return { ok: false, ms: Date.now() - start, body: null };
  }
}

export function emptyHistory(now) {
  return { since: now.toISOString(), updated: now.toISOString(), services: {}, deploys: [], flowdeskBuildCheckedAt: null };
}

export function record(h, name, r, now) {
  const day = now.toISOString().slice(0, 10);
  const s = (h.services[name] ??= { days: {} });
  const d = (s.days[day] ??= { ok: 0, total: 0, ms: 0 }); // ms: sum over successful checks
  d.total += 1;
  if (r.ok) { d.ok += 1; d.ms += r.ms; }
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86400_000).toISOString().slice(0, 10);
  for (const k of Object.keys(s.days)) if (k < cutoff) delete s.days[k];
}

/** The first build seen is only a baseline: we don't know when it went out. */
export function noteBuild(h, product, commit, now) {
  if (typeof commit !== "string" || !/^[0-9a-f]{7,40}$/.test(commit)) return;
  const c = commit.slice(0, 7);
  const last = h.deploys.find((x) => x.product === product);
  if (last?.commit === c) return;
  h.deploys.unshift({ product, commit: c, at: now.toISOString(), baseline: !last });
  h.deploys = h.deploys.slice(0, KEEP_DEPLOYS);
}

export async function run(h, now, fetcher = fetch, pause = 10_000) {
  const hour = now.getUTCHours();
  await Promise.all(TARGETS.map(async (t) => {
    if (t.hours && (hour < t.hours[0] || hour >= t.hours[1])) return;
    let r = await ask(t.url, fetcher);
    if (!r.ok) { await wait(pause); r = await ask(t.url, fetcher); }
    record(h, t.name, r, now);
    if (r.ok && t.commit) noteBuild(h, t.name, t.commit(r.body), now);
  }));
  if (!h.flowdeskBuildCheckedAt || now.getTime() - Date.parse(h.flowdeskBuildCheckedAt) > FLOWDESK_EVERY_MS) {
    const r = await ask("https://useflowdesk.vercel.app/api/health", fetcher);
    noteBuild(h, "FlowDesk", r.body?.commit, now);
    h.flowdeskBuildCheckedAt = now.toISOString();
  }
  h.updated = now.toISOString();
  return h;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const file = "history.json";
  const now = new Date();
  const h = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : emptyHistory(now);
  await run(h, now);
  writeFileSync(file, JSON.stringify(h));
  const day = now.toISOString().slice(0, 10);
  for (const [n, s] of Object.entries(h.services)) console.log(n, s.days[day] ?? "not checked at this hour");
}
