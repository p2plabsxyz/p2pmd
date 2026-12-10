// Reopening a note this computer hosts put a spinner over the page for about
// 3.4 seconds: hosting it again waits for the network, and only then did the
// note show, though its text was here all along. Now the note shows at once
// from this computer's copy, read only until it is open.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../p2p.js", import.meta.url), "utf8");
const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");

// A function of the page, whole, from its first line to its closing brace.
const fn = (head) => {
  const from = app.indexOf(head);
  assert.notEqual(from, -1, head);
  const to = app.indexOf("\n}\n", from);
  assert.notEqual(to, -1, head);
  return app.slice(from, to + 2);
};

const KEY = "hs://s000" + "ab".repeat(32);
const NOTE = "# Lisbon Saturday Plan\n\nMorning: a walk up to the castle.";

// The page's own joinRoom, with what it calls around it. `copy` is the text
// this computer keeps of the note; `opened` resolves when hosting it again
// is done. Returns the page's state and what was on screen at each step.
function page({ copy = NOTE, state = { creator: true, secure: true }, rehost = () => Promise.resolve({ key: KEY, localUrl: "http://127.0.0.1:65111" }), join = null } = {}) {
  const shown = { view: "setup", spinner: false, message: "", error: "" };
  const steps = [];
  const note = () => steps.push({ view: shown.view, spinner: shown.spinner, text: markdownInput.value, readOnly: markdownInput.readOnly });
  const classes = (...names) => {
    const set = new Set(names);
    return { add: (n) => set.add(n), remove: (n) => set.delete(n), contains: (n) => set.has(n), toggle: (n, on) => (on ? set.add(n) : set.delete(n)) };
  };
  const markdownInput = { value: "", readOnly: false };
  const elements = {
    markdownInput,
    roomKeyLabel: { textContent: "" },
    localUrlLabel: { textContent: "", href: "", removeAttribute(name) { if (name === "href") this.href = ""; } },
    roomRoleBadge: { classList: classes("role-badge", "hidden") },
    roomStatus: { classList: classes("hidden") },
    disconnectButton: { disabled: false },
    editorPage: { classList: classes("page") },
    joinRoomKey: { value: "" },
    localHostInput: { value: "" },
    localPortInput: { value: "" },
    udpMode: { checked: false },
  };
  const calls = {
    clearSetupError: () => { shown.error = ""; },
    showSpinner: (on) => { shown.spinner = on; note(); },
    setLoadingMessage: (text) => { shown.message = text; },
    setView: (view) => { shown.view = view; note(); },
    showSetupError: (text) => { shown.error = text; },
    resolveRoomState: () => state,
    buildJoinOptions: () => ({ secure: true }),
    loadRoomDraft: (key) => (key === KEY ? copy : ""),
    hasMeaningfulContent: (value) => typeof value === "string" && value.trim().length > 0,
    renderPreview: () => {},
    rehostRoom: () => rehost(),
    joinRoomWithOptions: async () => { if (!join) throw new Error("Failed to join room"); return join(); },
    roomAnswers: async () => false,
    closeRoomSession: async () => {},
    enterJoinedRoom: async () => { throw new Error("not in this test"); },
    persistRoomState: () => {},
    updateRoomUrl: () => {},
    setPrivacyChoice: () => {},
    scheduleDraftSave: () => {},
    syncJoinButton: () => {},
    loadRecentRooms: async () => {},
  };
  const run = new Function("elements", "calls", "shown", `
    const { ${Object.keys(elements).join(", ")} } = elements;
    const { ${Object.keys(calls).join(", ")} } = calls;
    const HOST_LOOK_MS = 15000;
    const SHARED_NOTE_LOOK_MS = 8000;
    const NO_HOST_MESSAGE = "Nobody has this note open right now.";
    let noteOpening = false;
    let currentRoomKey = null;
    let currentRoomUrl = null;
    let currentRole = null;
    let hostReachable = false;
    let seededFromHost = false;
    let aiWriting = null;
    function updateRoomStatus({ key, localUrl }) {
      roomKeyLabel.textContent = key;
      localUrlLabel.textContent = localUrl;
      roomStatus.classList.remove("hidden");
      setView("editor");
    }
    async function connectToRoom(localUrl, role) {
      currentRoomUrl = localUrl;
      currentRole = role;
      updateEditable();
    }
    ${fn("function canEdit() {")}
    ${fn("function updateEditable() {")}
    ${fn("function showNoteWhileOpening(key) {")}
    ${fn("function endNoteOpening() {")}
    ${fn("async function joinRoom(key, state = {}) {")}
    return { joinRoom, canEdit, opening: () => noteOpening };
  `);
  const pageFns = run(elements, calls, shown);
  return { ...pageFns, elements, shown, steps };
}

describe("reopening a note this computer hosts", () => {
  it("shows the note at once from this computer's copy, read only, and no spinner over it", async () => {
    let hosted;
    const p = page({ rehost: () => new Promise((resolve) => { hosted = resolve; }) });
    const joined = p.joinRoom(KEY, { creator: true, secure: true });
    // Hosting it again still waits for the network: the note is already there.
    assert.equal(p.shown.view, "editor");
    assert.equal(p.shown.spinner, false);
    assert.equal(p.elements.markdownInput.value, NOTE);
    assert.equal(p.elements.markdownInput.readOnly, true);
    assert.equal(p.canEdit(), false);
    assert.equal(p.elements.editorPage.classList.contains("host-away"), true);
    assert.equal(p.elements.roomKeyLabel.textContent, KEY);
    assert.equal(p.elements.localUrlLabel.textContent, "Opening…");
    assert.equal(p.elements.roomStatus.classList.contains("hidden"), false);
    assert.equal(p.elements.roomRoleBadge.classList.contains("hidden"), true);
    // Leaving then would bring it back once it is open.
    assert.equal(p.elements.disconnectButton.disabled, true);
    hosted({ key: KEY, localUrl: "http://127.0.0.1:65111" });
    await joined;
    assert.equal(p.opening(), false);
    assert.equal(p.canEdit(), true);
    assert.equal(p.elements.markdownInput.readOnly, false);
    assert.equal(p.elements.editorPage.classList.contains("host-away"), false);
    assert.equal(p.elements.disconnectButton.disabled, false);
    assert.equal(p.elements.localUrlLabel.textContent, "http://127.0.0.1:65111");
    // Once the note is on screen, the spinner never comes over it.
    const first = p.steps.findIndex((step) => step.view === "editor" && step.text === NOTE);
    assert.notEqual(first, -1);
    assert.deepEqual(p.steps.slice(first).filter((step) => step.spinner), []);
  });

  it("keeps the spinner when this computer has no copy of the note", async () => {
    let hosted;
    const p = page({ copy: "", rehost: () => new Promise((resolve) => { hosted = resolve; }) });
    const joined = p.joinRoom(KEY, { creator: true, secure: true });
    assert.equal(p.shown.spinner, true);
    assert.equal(p.shown.view, "setup");
    assert.equal(p.opening(), false);
    hosted({ key: KEY, localUrl: "http://127.0.0.1:65111" });
    await joined;
    assert.equal(p.shown.spinner, false);
    assert.equal(p.shown.view, "editor");
    assert.equal(p.canEdit(), true);
  });

  it("goes back to the start screen when the note does not open, and nothing stays read only", async () => {
    const p = page({ rehost: () => Promise.reject(new Error("Failed to rehost room")) });
    await p.joinRoom(KEY, { creator: true, secure: true });
    assert.equal(p.shown.view, "setup");
    assert.equal(p.shown.spinner, false);
    assert.equal(p.shown.error, "Failed to join room");
    assert.equal(p.opening(), false);
    assert.equal(p.elements.disconnectButton.disabled, false);
    assert.equal(p.elements.markdownInput.readOnly, false);
  });

  it("joins someone else's note as before: the spinner while it looks for the host", async () => {
    let answer;
    const p = page({ state: {}, join: () => new Promise((resolve) => { answer = resolve; }) });
    const joined = p.joinRoom(KEY, {});
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(p.shown.spinner, true);
    assert.equal(p.shown.view, "setup");
    assert.equal(p.opening(), false);
    answer({ hosted: false, localUrl: "http://127.0.0.1:65112" });
    await joined;
    assert.equal(p.shown.error, "Nobody has this note open right now.");
  });

  it("gives the room the note as on a first open, though it was on screen already", () => {
    const connect = fn("async function connectToRoom(");
    assert.match(connect, /const shown = noteOpening \? "" : markdownInput\.value;\s*if \(snapshotContent !== shown\) \{\s*if \(snapshotContent !== markdownInput\.value\) \{\s*markdownInput\.value = snapshotContent;\s*renderPreview\(\);\s*\}\s*if \(hasRoomSnapshot && \(!serverHadMeaningful \|\| role === "host"\)\) \{\s*await postContentNow\(\);/);
    // A note on several of this person's devices shows too, while they are asked.
    const join = fn("async function joinRoom(");
    assert.ok(join.indexOf("if (shouldRehost) showNoteWhileOpening(key);") < join.indexOf("if (resolvedState.shared) {"));
    assert.match(css, /#disconnect-room:disabled \{\s*cursor: default;\s*opacity: 0\.55;\s*\}/);
  });
});
