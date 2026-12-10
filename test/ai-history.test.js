// History in the middle of a run: opening an old prompt put it into the
// editor at once, and the run going on and what the editor had were gone.
// Now the run going is on top of History, marked as in progress, and an
// item opens as a view; only Use this puts it in, and never during a run.
// P2PMD and PeerPad have the same file, so keep the two alike.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { historyRows, promptLine, resultOf, useBlocked, PROMPT_CHARS } from "../ai-history.js";

const entry = (sessionId, role, content, ts) => ({ appId: "p2pmd", sessionId, role, content, ts });

describe("the History list", () => {
  const entries = [
    entry("a", "user", "Write a note about otters", "2026-11-25T09:00:00.000Z"),
    entry("a", "assistant", "# Otters", "2026-11-25T09:00:00.000Z"),
    entry("b", "user", "Write a note about the moon", "2026-11-25T10:00:00.000Z"),
    entry("b", "assistant", "# The Moon", "2026-11-25T10:00:00.000Z")
  ];
  const stopped = [{ id: "s1", prompts: ["Write about tea"], reason: "stop", endedAt: Date.parse("2026-11-25T09:30:00.000Z") }];

  it("puts the run going now on top, marked as in progress, with its prompt", () => {
    const rows = historyRows({ running: { prompt: "Write about rivers", status: "Writing…" }, stopped, entries });
    assert.deepEqual(rows[0], { kind: "running", prompt: "Write about rivers", status: "Writing…" });
    assert.deepEqual(rows.map((r) => r.kind), ["running", "memory", "stopped", "memory"]);
  });

  it("lists stopped and finished runs together, newest first", () => {
    const rows = historyRows({ stopped, entries });
    assert.deepEqual(rows.map((r) => r.kind === "stopped" ? r.job.prompts[0] : r.entry.content), ["Write a note about the moon", "Write about tea", "Write a note about otters"]);
  });

  it("lists AI memory newest first, prompts only", () => {
    const rows = historyRows({ entries });
    assert.deepEqual(rows.map((r) => r.entry.content), ["Write a note about the moon", "Write a note about otters"]);
  });

  it("has no in progress row once the run ends, and the run is a normal entry", () => {
    const during = historyRows({ running: { prompt: "Write about rivers" }, entries });
    const after = historyRows({ entries: [...entries, entry("c", "user", "Write about rivers", "2026-11-25T11:00:00.000Z"), entry("c", "assistant", "# Rivers", "2026-11-25T11:00:00.000Z")] });
    assert.equal(during[0].kind, "running");
    assert.deepEqual(after.map((r) => r.kind), ["memory", "memory", "memory"]);
    assert.equal(after[0].entry.content, "Write about rivers");
  });

  it("shows no run without a prompt, and takes nothing it cannot read", () => {
    assert.deepEqual(historyRows({ running: { prompt: "  " } }), []);
    assert.deepEqual(historyRows({ running: null, stopped: [null, "x"], entries: [null, { role: "user", content: 5 }] }), []);
    assert.deepEqual(historyRows(), []);
  });
});

describe("an item opened", () => {
  it("shows what the run made, from its session", () => {
    assert.equal(resultOf([entry("a", "user", "q", ""), entry("a", "assistant", "# Otters", "")]), "# Otters");
    assert.equal(resultOf([entry("a", "user", "q", "")]), "");
    assert.equal(resultOf(null), "");
  });

  it("puts nothing into the editor while a run goes, while it cannot change, or when there is nothing", () => {
    assert.equal(useBlocked({ text: "# Otters", running: true }), "running");
    assert.equal(useBlocked({ text: "# Otters", running: true, readOnly: true }), "running");
    assert.equal(useBlocked({ text: "# Otters", readOnly: true }), "away");
    assert.equal(useBlocked({ text: "  ", running: false }), "empty");
    assert.equal(useBlocked({ text: "# Otters" }), "");
  });
});

describe("a prompt in the list", () => {
  it("is one line, cut to fit", () => {
    assert.equal(promptLine("Write\n\na note  about otters"), "Write a note about otters");
    const long = promptLine("word ".repeat(60));
    assert.ok(long.length <= PROMPT_CHARS);
    assert.ok(long.endsWith("…"));
  });
});
