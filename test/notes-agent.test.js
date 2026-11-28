// Notes as AI Chat's agents use them. What has to hold: a note is found by
// its own heading whatever the capitals; a note an agent makes keeps its
// name as it grows; a write reaches every place the note is read from when
// it opens, or none of them; and a note this device only joined, or a key
// that is not a private note's, is never written.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  MAX_NOTE_TEXT,
  agentNoteName,
  createAgentNote,
  findAgentNotes,
  listAgentNotes,
  readAgentNote,
  sameNameKey,
  textNamed,
  writeAgentNote,
} from "../notes-agent.js";
import { collectRecentNotes } from "../recent-notes.js";
import { describeP2pmdNote } from "../note-title.js";

class MemoryStorage {
  constructor(entries = {}) {
    this.map = new Map(Object.entries(entries));
  }

  get length() {
    return this.map.size;
  }

  key(index) {
    return [...this.map.keys()][index] ?? null;
  }

  getItem(name) {
    return this.map.has(name) ? this.map.get(name) : null;
  }

  setItem(name, value) {
    this.map.set(name, String(value));
  }
}

const key = (letter) => `hs://s000${letter.repeat(64)}`;
const publicKey = (letter) => `hs://0000${letter.repeat(52)}`;

function hosted(storage, noteKey, text, extra = {}) {
  const state = JSON.stringify({ key: noteKey, savedAt: 1000, creator: true, ...extra });
  storage.setItem(`p2pmd-room-${noteKey}`, state);
  storage.setItem(`p2pmd-room-${noteKey.slice(5)}`, state);
  storage.setItem(`p2pmd-room-content-${noteKey}`, text);
}

// The drafts drive, in memory. down: every read and write fails.
function fakeDrive({ down = false, refuse = [] } = {}) {
  const files = new Map();
  return {
    files,
    async read(noteKey, kind) {
      if (down) return { found: false, text: "", failed: true };
      const name = `${noteKey} ${kind}`;
      return files.has(name) ? { found: true, text: files.get(name) } : { found: false, text: "" };
    },
    async write(noteKey, kind, text) {
      if (down || refuse.includes(kind)) return false;
      files.set(`${noteKey} ${kind}`, text);
      return true;
    },
  };
}

describe("a note's name for an agent", () => {
  it("is its own heading, whatever P2PMD's list makes of it", () => {
    assert.equal(agentNoteName("# Reading\n\n- Dune"), "Reading");
    // The list says "Notes: Bread, Milk": the name stays the heading.
    assert.equal(agentNoteName("# Notes\n\n- Bread\n- Milk"), "Notes");
    assert.equal(describeP2pmdNote("# Notes\n\n- Bread\n- Milk").title, "Notes: Bread, Milk");
    assert.equal(agentNoteName("# TODO"), "TODO");
    assert.equal(agentNoteName("## Second\n\n# First"), "First");
  });

  it("is what the list calls a note with no heading, and nothing for an empty one", () => {
    assert.equal(agentNoteName("- Bread\n- Milk\n- Eggs\n- Tea"), "Bread, Milk, Eggs...");
    assert.equal(agentNoteName(""), "");
  });

  it("is compared without markdown, in any capitals, with spaces at the ends left out", () => {
    assert.equal(sameNameKey("  Reading  "), sameNameKey("reading"));
    assert.equal(sameNameKey("My *plan*"), sameNameKey("my plan"));
    assert.notEqual(sameNameKey("Reading"), sameNameKey("Reading list"));
    assert.equal(sameNameKey("   "), "");
    assert.equal(sameNameKey("***"), "");
  });

  it("goes on top of a note an agent writes, once", () => {
    assert.equal(textNamed("Reading", "- Dune"), "# Reading\n\n- Dune");
    assert.equal(textNamed("Reading", "# reading\n\n- Dune"), "# reading\n\n- Dune");
    assert.equal(textNamed("Reading", "# Other\n\n- Dune"), "# Reading\n\n# Other\n\n- Dune");
    assert.equal(textNamed("Reading", ""), "# Reading\n");
    assert.equal(agentNoteName(textNamed("Notes", "- Bread")), "Notes");
  });
});

describe("the notes an agent can see", () => {
  it("lists each note once, newest first, with its name and whether this device keeps it", () => {
    const storage = new MemoryStorage();
    hosted(storage, key("a"), "# Reading\n\n- Dune", { savedAt: 10 });
    hosted(storage, key("b"), "# Plans", { savedAt: 20, shared: true });
    storage.setItem(`p2pmd-room-${publicKey("c")}`, JSON.stringify({ key: publicKey("c"), savedAt: 30 }));
    storage.setItem(`p2pmd-room-content-${publicKey("c")}`, "# Theirs");
    assert.deepEqual(listAgentNotes(storage).map((n) => [n.name, n.hosted, n.shared]), [["Theirs", false, false], ["Plans", true, true], ["Reading", true, false]]);
  });

  it("finds a note by its name in any capitals, the newest first when two share it", () => {
    const storage = new MemoryStorage();
    hosted(storage, key("a"), "# Reading\n\nold", { savedAt: 10 });
    hosted(storage, key("b"), "# reading\n\nnew", { savedAt: 20 });
    hosted(storage, key("c"), "# Reading list", { savedAt: 30 });
    assert.deepEqual(findAgentNotes(storage, "READING").map((n) => n.key), [key("b"), key("a")]);
    assert.deepEqual(findAgentNotes(storage, "nothing"), []);
    assert.deepEqual(findAgentNotes(storage, ""), []);
  });

  it("reads a note by its key, with either spelling of it", () => {
    const storage = new MemoryStorage();
    hosted(storage, key("a"), "# Reading\n\n- Dune");
    assert.deepEqual(readAgentNote(storage, key("a").slice(5)), { key: key("a"), name: "Reading", text: "# Reading\n\n- Dune", hosted: true, shared: false });
    assert.equal(readAgentNote(storage, key("z")), null);
    assert.equal(readAgentNote(storage, "constructor"), null);
  });
});

describe("a note an agent makes", () => {
  it("is a private note this device hosts, on the start screen's list at once", () => {
    const storage = new MemoryStorage();
    assert.equal(createAgentNote(storage, key("a"), "# Reading\n\n- Dune", { name: "reading", now: 5000 }), true);
    const state = JSON.parse(storage.getItem(`p2pmd-room-${key("a")}`));
    assert.deepEqual(state, { key: key("a"), savedAt: 5000, creator: true, secure: true });
    assert.equal(storage.getItem(`p2pmd-room-${key("a").slice(5)}`), JSON.stringify(state));
    // As the start screen reads it: one note, to reopen, named by its heading.
    const recent = collectRecentNotes([state, state]);
    assert.deepEqual(recent, [{ key: key("a"), savedAt: 5000, hosted: true }]);
    assert.equal(describeP2pmdNote(storage.getItem(`p2pmd-room-content-${key("a")}`)).label, "Note - Reading");
  });

  it("never takes a key that is not a private note's, or one that is in use", () => {
    const storage = new MemoryStorage();
    assert.equal(createAgentNote(storage, publicKey("a"), "# X", { name: "X" }), false);
    assert.equal(createAgentNote(storage, "hs://p2pmd", "# X", { name: "X" }), false);
    assert.equal(createAgentNote(storage, key("a"), `# X\n${"x".repeat(MAX_NOTE_TEXT)}`, { name: "X" }), false);
    hosted(storage, key("b"), "# Mine");
    assert.equal(createAgentNote(storage, key("b"), "# Other", { name: "Other" }), false);
    assert.equal(storage.getItem(`p2pmd-room-content-${key("b")}`), "# Mine");
    assert.equal(storage.length, 3);
  });

  it("is not made when its text would not be found again under its name", () => {
    const storage = new MemoryStorage();
    // A name that is only markdown reads as no name at all.
    assert.equal(createAgentNote(storage, key("a"), textNamed("***", "body"), { name: "***" }), false);
    assert.equal(createAgentNote(storage, key("a"), "# Other\n\nbody", { name: "Reading" }), false);
    assert.equal(createAgentNote(storage, key("a"), "# Reading", {}), false);
    assert.equal(storage.length, 0);
  });
});

describe("a write to a note this device keeps", () => {
  it("reaches the draft, the copy and this page's text, and drops the history that would bring the old text back", async () => {
    const storage = new MemoryStorage();
    hosted(storage, key("a"), "# Reading\n\n- Dune");
    const drive = fakeDrive();
    drive.files.set(`${key("a")} draft`, JSON.stringify({ content: "# Reading\n\n- Dune", yjsState: "AAEC", title: "My list", protocol: "hyper" }));
    drive.files.set(`${key("a")} copy`, "# Reading\n\n- Dune");
    const text = "# Reading\n\n- Dune\n- Hyperion";
    assert.deepEqual(await writeAgentNote(storage, key("a"), text, { drive, now: 7000 }), { ok: true });
    assert.equal(drive.files.get(`${key("a")} copy`), text);
    assert.deepEqual(JSON.parse(drive.files.get(`${key("a")} draft`)), { title: "My list", protocol: "hyper", content: text, updatedAt: 7000, roomKey: key("a") });
    assert.equal(storage.getItem(`p2pmd-room-content-${key("a")}`), text);
    assert.equal(JSON.parse(storage.getItem(`p2pmd-room-${key("a")}`)).savedAt, 7000);
    assert.equal(JSON.parse(storage.getItem(`p2pmd-room-${key("a")}`)).creator, true);
  });

  it("changes nothing here when the drafts drive does not take it", async () => {
    for (const drive of [fakeDrive({ down: true }), fakeDrive({ refuse: ["copy"] }), fakeDrive({ refuse: ["draft"] }), null]) {
      const storage = new MemoryStorage();
      hosted(storage, key("a"), "# Reading\n\n- Dune");
      const out = await writeAgentNote(storage, key("a"), "# Reading\n\nnew", { drive });
      assert.deepEqual({ ok: out.ok, reason: out.reason }, { ok: false, reason: "drive" });
      assert.equal(storage.getItem(`p2pmd-room-content-${key("a")}`), "# Reading\n\n- Dune");
      assert.equal(JSON.parse(storage.getItem(`p2pmd-room-${key("a")}`)).savedAt, 1000);
    }
  });

  it("is refused for a note this device only joined, a note it does not have, and text past the limit", async () => {
    const storage = new MemoryStorage();
    storage.setItem(`p2pmd-room-${publicKey("c")}`, JSON.stringify({ key: publicKey("c"), savedAt: 30 }));
    storage.setItem(`p2pmd-room-content-${publicKey("c")}`, "# Theirs");
    const drive = fakeDrive();
    assert.deepEqual(await writeAgentNote(storage, publicKey("c"), "# Theirs\n\nmine now", { drive }), { ok: false, reason: "guest" });
    assert.deepEqual(await writeAgentNote(storage, key("z"), "x", { drive }), { ok: false, reason: "missing" });
    hosted(storage, key("a"), "# A");
    assert.deepEqual(await writeAgentNote(storage, key("a"), "x".repeat(MAX_NOTE_TEXT + 1), { drive }), { ok: false, reason: "too-long" });
    assert.equal(drive.files.size, 0);
    assert.equal(storage.getItem(`p2pmd-room-content-${publicKey("c")}`), "# Theirs");
  });

  it("only brings this page's text up to date for a note that is open, where everyone has the change already", async () => {
    const storage = new MemoryStorage();
    storage.setItem(`p2pmd-room-${publicKey("c")}`, JSON.stringify({ key: publicKey("c"), savedAt: 30 }));
    storage.setItem(`p2pmd-room-content-${publicKey("c")}`, "# Theirs");
    const drive = fakeDrive();
    assert.deepEqual(await writeAgentNote(storage, publicKey("c"), "# Theirs\n\nadded", { drive, local: true, now: 99 }), { ok: true });
    assert.equal(storage.getItem(`p2pmd-room-content-${publicKey("c")}`), "# Theirs\n\nadded");
    assert.equal(drive.files.size, 0);
  });
});
