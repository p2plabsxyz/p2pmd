// The notes page AI Chat's agents use (notes-transfer-page.js), with a hyper
// node that never answers: an agent's write fails in time, as a read or
// write that never answers does, and is not left waiting on PeerSky's own
// limit for the whole call.
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";

const key = `hs://s000${"a".repeat(64)}`;

describe("the notes page for agents", () => {
  it("fails a write in time when the drafts drive never opens", async () => {
    const storage = new Map([[`p2pmd-room-${key}`, JSON.stringify({ key, savedAt: 1000, creator: true })]]);
    globalThis.localStorage = {
      get length() { return storage.size; },
      key: (i) => [...storage.keys()][i] ?? null,
      getItem: (name) => (storage.has(name) ? storage.get(name) : null),
      setItem: (name, value) => storage.set(name, String(value)),
    };
    globalThis.window = {};
    const asked = [];
    globalThis.fetch = (url, { signal } = {}) => {
      asked.push(url);
      return new Promise((resolve, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    };
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      await import("../notes-transfer-page.js");
      let result = null;
      window.p2pmdNotes.agent.write(key, "# Plan\nNew text", {}).then((r) => { result = r; });
      for (let i = 0; i < 40 && result === null; i++) {
        await new Promise((resolve) => setImmediate(resolve));
        mock.timers.tick(500);
      }
      assert.deepEqual(result, { ok: false, reason: "drive", at: "read" });
      // Tried twice, then given up.
      assert.equal(asked.length, 2);
      assert.ok(asked.every((url) => url.startsWith("hyper://localhost/?key=")));
    } finally {
      mock.timers.reset();
    }
  });
});
