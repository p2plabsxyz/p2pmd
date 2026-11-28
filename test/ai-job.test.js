// A reload in the middle of Local AI lost the prompt, and the run never
// reached History, as it had not finished. ai-job.js keeps the run as it
// goes. ai-job.js is the same file in P2PMD and PeerPad, and so is this test.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { createJobStore, dropStoppedBefore, jobsKey, keysUnder, readJobs, cleanJob, stoppedText, recoverFree, MAX_STOPPED, STOPPED_DAYS } from "../ai-job.js";

function memoryStorage({ full = false } = {}) {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      if (full && String(v).length > 400) throw new Error("QuotaExceededError");
      map.set(k, String(v));
    },
    removeItem: (k) => map.delete(k),
    // As localStorage lists its keys.
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null
  };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function run(id, overrides = {}) {
  return { id, prompts: ["Write a table of the fastest animals"], model: "q", step: 0, steps: 1, label: "Starting", partial: "", ...overrides };
}

describe("a run kept as it goes", () => {
  it("is kept from its start, with its prompt and model", () => {
    const storage = memoryStorage();
    const jobs = createJobStore(storage, jobsKey("p2pmd", "hs://a"));
    jobs.start(run("1"));
    const { running } = readJobs(storage, jobsKey("p2pmd", "hs://a"));
    assert.deepEqual(running.prompts, ["Write a table of the fastest animals"]);
    assert.equal(running.model, "q");
  });

  it("keeps the steps done at once, and the words so far a moment later", async () => {
    const storage = memoryStorage();
    const jobs = createJobStore(storage, "k", { every: 30 });
    jobs.start(run("1", { steps: 5 }));
    jobs.update("1", { step: 3, label: "Writing the JavaScript", done: { name: { name: "Web" }, plan: "A plan.", html: "<p>Hi</p>" } });
    jobs.update("1", { partial: "let a" });
    jobs.update("1", { partial: "let a = 1" });
    let { running } = readJobs(storage, "k");
    assert.equal(running.step, 3);
    assert.equal(running.done.html, "<p>Hi</p>");
    assert.equal(running.partial, "");
    await wait(60);
    ({ running } = readJobs(storage, "k"));
    assert.equal(running.partial, "let a = 1");
  });

  it("writes the words so far at once when the page goes", () => {
    const storage = memoryStorage();
    const jobs = createJobStore(storage, "k", { every: 60_000 });
    jobs.start(run("1"));
    jobs.update("1", { partial: "# Fastest" });
    jobs.flush();
    assert.equal(readJobs(storage, "k").running.partial, "# Fastest");
  });

  it("forgets a run that finished, and stopped runs of the same prompts", () => {
    const storage = memoryStorage();
    const jobs = createJobStore(storage, "k");
    jobs.start(run("1"));
    jobs.end("1", "stop", { partial: "half" });
    jobs.start(run("2"));
    jobs.end("2", "done");
    assert.deepEqual(readJobs(storage, "k"), { running: null, stopped: [] });
    assert.equal(storage.getItem("k"), null);
  });

  it("keeps a run that stopped or failed, newest first, with why", () => {
    const storage = memoryStorage();
    const jobs = createJobStore(storage, "k");
    jobs.start(run("1"));
    jobs.end("1", "stop", { partial: "half" });
    jobs.start(run("2", { prompts: ["Another"] }));
    jobs.end("2", "error", { error: "Model error: gone" });
    const { stopped } = jobs.list();
    assert.deepEqual(stopped.map((s) => [s.id, s.reason]), [["2", "error"], ["1", "stop"]]);
    assert.equal(stopped[1].partial, "half");
    assert.equal(stopped[0].error, "Model error: gone");
  });

  it("forgets a run Clear ended, or one a longer prompt took over", () => {
    const storage = memoryStorage();
    const jobs = createJobStore(storage, "k");
    jobs.start(run("1"));
    jobs.end("1", "cleared");
    jobs.start(run("2"));
    jobs.end("2", "replaced");
    assert.deepEqual(jobs.list(), { running: null, stopped: [] });
  });

  it("puts a retried run in the place of the stopped one", () => {
    const storage = memoryStorage();
    const jobs = createJobStore(storage, "k");
    jobs.start(run("1"));
    jobs.end("1", "error");
    jobs.start(run("2"), { replaces: "1" });
    assert.deepEqual(jobs.list().stopped, []);
    assert.equal(jobs.list().running.id, "2");
  });
});

describe("a reload in the middle of a run", () => {
  it("finds the run stopped where it was, prompt, steps and words", () => {
    const storage = memoryStorage();
    const before = createJobStore(storage, jobsKey("peerpad"));
    before.start(run("1", { steps: 5 }));
    before.update("1", { step: 3, label: "Writing the JavaScript", done: { name: { name: "Web" }, plan: "Plan", html: "<b>x</b>" }, partial: "let a" });
    before.flush();

    // The page loads again.
    const after = createJobStore(storage, jobsKey("peerpad"));
    const stopped = after.recover();
    assert.equal(stopped.reason, "reload");
    assert.equal(stopped.step, 3);
    assert.deepEqual(stopped.done, { name: { name: "Web" }, plan: "Plan", html: "<b>x</b>" });
    assert.equal(stopped.partial, "let a");
    assert.equal(stoppedText(stopped), "Stopped at step 4 of 5 (Writing the JavaScript): the page reloaded.");
    // In History from now on, and taken back only once.
    assert.equal(after.list().stopped[0].id, "1");
    assert.equal(after.recover(), null);
  });

  it("finds a run its note was left in the middle of, and says so", () => {
    const storage = memoryStorage();
    const jobs = createJobStore(storage, jobsKey("p2pmd", "hs://a"));
    jobs.start(run("1"));
    jobs.update("1", { reason: "left", prompts: ["Write a table of the fastest animals", "Add lifespans"], partial: "# Fastest" });
    jobs.flush();
    // Opening the note again.
    const stopped = createJobStore(storage, jobsKey("p2pmd", "hs://a")).recover();
    assert.equal(stopped.reason, "left");
    assert.deepEqual(stopped.prompts, ["Write a table of the fastest animals", "Add lifespans"]);
    assert.equal(stoppedText(stopped), "Stopped 2 words in: the note was left.");
  });

  // AI Chat once kept "\u26a0\ufe0f Stopped" as the answer after a refresh. Here the
  // words so far are the model's alone; why it stopped is said beside them.
  it("leaves the model's words as they were, with no warning written into them", () => {
    const storage = memoryStorage();
    const before = createJobStore(storage, "k", { every: 0 });
    before.start(run("1"));
    before.update("1", { label: "Writing", partial: "# Fastest animals\n\nThe cheetah" });
    before.flush();
    const stopped = createJobStore(storage, "k").recover();
    assert.equal(stopped.partial, "# Fastest animals\n\nThe cheetah");
    assert.doesNotMatch(JSON.stringify([stopped.partial, stopped.prompts, stopped.done]), /Stopped|\u26a0/);
    assert.match(stoppedText(stopped), /^Stopped 5 words in: the page reloaded\.$/);
    // A run that failed keeps its error apart from its words too.
    before.start(run("2"));
    before.update("2", { partial: "Half" });
    const failed = before.end("2", "error", { error: "Stopped" });
    assert.equal(failed.partial, "Half");
  });

  it("says how far a run of one step got", () => {
    assert.equal(stoppedText(cleanJob({ ...run("1"), partial: "Fastest animals on land", reason: "reload" })), "Stopped 4 words in: the page reloaded.");
    assert.equal(stoppedText(cleanJob({ ...run("1"), reason: "stop" })), "Stopped before the first words: Stop was pressed.");
    assert.equal(stoppedText(cleanJob({ ...run("1"), partial: "One", reason: "left" })), "Stopped 1 word in: the note was left.");
    assert.equal(stoppedText(cleanJob({ ...run("1"), steps: 5, step: 2, label: "Writing the HTML", reason: "loop" })), "Stopped at step 3 of 5 (Writing the HTML): the model kept repeating itself.");
  });

  it("does not take a run another tab of the same note is still running", async () => {
    const storage = memoryStorage();
    const jobs = createJobStore(storage, "k");
    jobs.start(run("1"));
    const held = { request: async (name, options, callback) => callback(null) };
    assert.equal(await recoverFree(jobs, held), null);
    assert.equal(jobs.list().running.id, "1");
    const free = { request: async (name, options, callback) => callback({ name }) };
    assert.equal((await recoverFree(jobs, free)).id, "1");
  });
});

describe("what one note keeps of its runs", () => {
  it("is its own: a run in one note never shows in another", () => {
    const storage = memoryStorage();
    const a = createJobStore(storage, jobsKey("p2pmd", "hs://a"));
    const b = createJobStore(storage, jobsKey("p2pmd", "hs://b"));
    a.start(run("1"));
    a.end("1", "stop");
    assert.equal(a.list().stopped.length, 1);
    assert.deepEqual(b.list(), { running: null, stopped: [] });
    assert.equal(b.recover(), null);
  });

  it("is never under P2PMD's prefix for notes, which reads each key there as a note", () => {
    assert.ok(!jobsKey("p2pmd", "hs://a").startsWith("p2pmd-room-"));
    assert.equal(jobsKey("peerpad"), "peerpad-ai-jobs");
  });

  it("keeps ten stopped runs, for a month", () => {
    const storage = memoryStorage();
    let clock = Date.parse("2026-11-01T00:00:00Z");
    const jobs = createJobStore(storage, "k", { now: () => clock });
    for (let i = 0; i < MAX_STOPPED + 3; i++) {
      jobs.start(run(String(i), { prompts: [`Prompt ${i}`] }));
      jobs.end(String(i), "stop");
    }
    assert.equal(jobs.list().stopped.length, MAX_STOPPED);
    assert.equal(jobs.list().stopped[0].id, String(MAX_STOPPED + 2));
    clock += (STOPPED_DAYS + 1) * 86_400_000;
    assert.equal(jobs.list().stopped.length, 0);
  });

  it("cuts what it keeps to size and drops what does not read", () => {
    assert.equal(cleanJob({ id: "1", prompts: [] }), null);
    assert.equal(cleanJob({ prompts: ["x"] }), null);
    const job = cleanJob({ id: "1", prompts: ["x".repeat(30_000)], partial: "y".repeat(300_000), step: 9, steps: 5, done: { html: "<p>", "bad key!": "z", name: { name: "N", extra: 1 } } });
    assert.equal(job.prompts[0].length, 20_000);
    assert.equal(job.partial.length, 200_000);
    assert.equal(job.step, 4);
    assert.deepEqual(job.done, { html: "<p>", name: { name: "N" } });
    const storage = memoryStorage();
    storage.setItem("k", "{not json");
    assert.deepEqual(readJobs(storage, "k"), { running: null, stopped: [] });
  });

  it("keeps the run without its words when the storage is full", () => {
    const storage = memoryStorage({ full: true });
    const jobs = createJobStore(storage, "k", { every: 0 });
    jobs.start(run("1"));
    jobs.update("1", { partial: "w ".repeat(400) });
    jobs.flush();
    const { running } = readJobs(storage, "k");
    assert.equal(running.id, "1");
    assert.equal(running.partial, "");
  });

  it("goes when the storage throws, without breaking the run", () => {
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); }, removeItem: () => {} };
    const jobs = createJobStore(broken, "k");
    assert.doesNotThrow(() => jobs.start(run("1")));
    assert.doesNotThrow(() => jobs.end("1", "done"));
    assert.deepEqual(jobs.list(), { running: null, stopped: [] });
  });
});

describe("Clear memory in Settings", () => {
  // Three notes' runs, kept as the page keeps them, at times a test picks.
  function kept(storage, doc, { stoppedAt = [], running = null } = {}) {
    let clock = 0;
    const store = createJobStore(storage, jobsKey("p2pmd", doc), { now: () => clock, every: 0 });
    stoppedAt.forEach((at, i) => {
      clock = at;
      store.start(run(`${doc || "one"}${i}`, { prompts: [`A secret plan ${doc} ${i}`], partial: "words so far" }));
      clock = at + 5;
      store.end(`${doc || "one"}${i}`, "stop");
    });
    if (running !== null) {
      clock = running;
      store.start(run(`${doc}run`, { prompts: ["Still going"] }));
    }
    return store;
  }

  it("takes the stopped runs of every note that began before it, prompts and words so far", () => {
    const storage = memoryStorage();
    kept(storage, "note-a", { stoppedAt: [1000, 2000] });
    kept(storage, "note-b", { stoppedAt: [3000] });
    kept(storage, "note-c", { stoppedAt: [9000] });
    // Other things in the same storage: a note, PeerPad's runs, a look-alike key.
    storage.setItem("p2pmd-room-note-a", "# My note");
    storage.setItem("p2pmd-ai-jobs-old", JSON.stringify({ v: 1, running: null, stopped: [] }));
    kept(storage, "", { stoppedAt: [1500] });
    const peerpad = createJobStore(storage, jobsKey("peerpad"), { now: () => 1200, every: 0 });
    peerpad.start(run("pad0"));
    peerpad.end("pad0", "stop");

    // Memory was cleared at 5000.
    assert.equal(dropStoppedBefore(storage, "p2pmd", 5000), 4);
    assert.equal(storage.getItem(jobsKey("p2pmd", "note-a")), null);
    assert.equal(storage.getItem(jobsKey("p2pmd", "note-b")), null);
    assert.equal(storage.getItem(jobsKey("p2pmd")), null);
    assert.deepEqual(readJobs(storage, jobsKey("p2pmd", "note-c")).stopped.map((j) => j.id), ["note-c0"]);
    for (const value of storage.map.values()) assert.doesNotMatch(value, /A secret plan note-[ab]|A secret plan {2}0/);
    // Nothing else went.
    assert.equal(storage.getItem("p2pmd-room-note-a"), "# My note");
    assert.ok(storage.getItem("p2pmd-ai-jobs-old"));
    assert.equal(readJobs(storage, jobsKey("peerpad")).stopped.length, 1);
    // Asked again, nothing more goes.
    assert.equal(dropStoppedBefore(storage, "p2pmd", 5000), 0);
  });

  it("goes by when a run began: one stopped since, with a prompt from before, goes too", () => {
    const storage = memoryStorage();
    let clock = 4000;
    const store = createJobStore(storage, jobsKey("p2pmd", "n"), { now: () => clock, every: 0 });
    store.start(run("early", { prompts: ["Asked before the clear"] }));
    clock = 6000;
    store.end("early", "stop");
    clock = 7000;
    store.start(run("late", { prompts: ["Asked after the clear"] }));
    clock = 7500;
    store.end("late", "error");
    assert.equal(dropStoppedBefore(storage, "p2pmd", 5000), 1);
    assert.deepEqual(store.list().stopped.map((j) => j.id), ["late"]);
  });

  it("leaves the run going now, and does nothing when memory was never cleared", () => {
    const storage = memoryStorage();
    const store = kept(storage, "n", { stoppedAt: [1000], running: 2000 });
    for (const never of [0, -1, NaN, undefined, null, "5000"]) assert.equal(dropStoppedBefore(storage, "p2pmd", never), 0);
    assert.equal(store.list().stopped.length, 1);
    assert.equal(dropStoppedBefore(storage, "p2pmd", 5000), 1);
    assert.equal(store.list().running?.id, "nrun");
    assert.equal(store.list().stopped.length, 0);
    // A storage that cannot list its keys, or none at all, breaks nothing.
    assert.equal(dropStoppedBefore(null, "p2pmd", 5000), 0);
    assert.equal(dropStoppedBefore({ getItem: () => null }, "p2pmd", 5000), 0);
    assert.deepEqual(keysUnder({ length: 2, key: () => { throw new Error("no"); } }, "p2pmd-ai-jobs"), []);
  });
});
