import test from "node:test";
import assert from "node:assert/strict";
import { emptyHistory, noteBuild, record, run } from "./check.mjs";

const at = (s) => new Date(s);
const reply = (body, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

test("counts successes, failures and only successful times", () => {
  const h = emptyHistory(at("2026-12-25T06:00:00Z"));
  record(h, "A", { ok: true, ms: 100 }, at("2026-12-25T06:00:00Z"));
  record(h, "A", { ok: false, ms: 30000 }, at("2026-12-25T06:15:00Z"));
  assert.deepEqual(h.services.A.days["2026-12-25"], { ok: 1, total: 2, ms: 100 });
});

test("drops days older than 90", () => {
  const h = emptyHistory(at("2026-01-01T00:00:00Z"));
  record(h, "A", { ok: true, ms: 1 }, at("2026-01-01T00:00:00Z"));
  record(h, "A", { ok: true, ms: 1 }, at("2026-06-01T00:00:00Z"));
  assert.deepEqual(Object.keys(h.services.A.days), ["2026-06-01"]);
});

test("a deploy is a change of build; the first one is a baseline; junk is ignored", () => {
  const h = emptyHistory(at("2026-12-25T06:00:00Z"));
  for (const c of ["abcdef1", "abcdef1234", "<script>", undefined, "1234567"]) noteBuild(h, "FunFibe", c, at("2026-12-25T06:00:00Z"));
  assert.deepEqual(h.deploys.map((d) => [d.commit, d.baseline]), [["1234567", false], ["abcdef1", true]]);
});

test("Sentrix is not checked at night, and one retry forgives a slow start", async () => {
  const calls = {};
  const f = async (url) => {
    calls[url] = (calls[url] ?? 0) + 1;
    if (url.includes("funfibe")) return calls[url] === 1 ? reply("x", 503) : reply({ ok: true, commit: "c9d2b29" });
    if (url.endsWith("/api/health")) return reply({ commit: "4f7db31aaaaa" });
    return reply("<html>");
  };
  const h = await run(emptyHistory(at("2026-12-25T22:00:00Z")), at("2026-12-25T22:00:00Z"), f, 0);
  assert.equal(h.services.Sentrix, undefined);
  assert.deepEqual([h.services.FunFibe.days["2026-12-25"].ok, h.services.FunFibe.days["2026-12-25"].total], [1, 1]);
  assert.equal(h.deploys.length, 2);
  await run(h, at("2026-12-25T22:15:00Z"), f, 0);
  assert.equal(calls["https://useflowdesk.vercel.app/api/health"], 1);
});
