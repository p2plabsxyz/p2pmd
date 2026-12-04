// Disconnect kept the note's text and title in the editor, out of sight. The
// next note showed that text under its spinner while it opened, and took the
// title into its own draft. Now the note left is kept as it was, and then the
// editor is empty, as after a reload.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../p2p.js", import.meta.url), "utf8");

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
const TITLE = "Lisbon plan";

// The page's own disconnectRoom, in a note this computer hosts, with what it
// calls around it. Returns what was kept, and what the editor held at each
// step.
function page() {
  const markdownInput = { value: NOTE, readOnly: false };
  const titleInput = { value: TITLE };
  const preview = { text: NOTE };
  const steps = [];
  const kept = [];
  const note = (step) => steps.push({ step, text: markdownInput.value, title: titleInput.value, preview: preview.text });
  const classes = (...names) => {
    const set = new Set(names);
    return { add: (...n) => n.forEach((name) => set.add(name)), remove: (...n) => n.forEach((name) => set.delete(name)), contains: (n) => set.has(n) };
  };
  const elements = {
    markdownInput,
    titleInput,
    roomRoleBadge: { classList: classes("role-badge", "host") },
    roomStatus: { classList: classes() },
  };
  const calls = {
    noteText: () => markdownInput.value,
    saveRoomDraft: (key, text) => kept.push({ where: "local", key, text }),
    persistRoomLineAttributionsNow: () => {},
    flushYjsUpdate: async () => {},
    postContentNow: async () => kept.push({ where: "room", text: markdownInput.value }),
    saveRoomToHyperdrive: async (key, text) => kept.push({ where: "copy", key, text }),
    // As the page's: the draft is made from the editor as it is called.
    saveDraft: async () => kept.push({ where: "draft", text: markdownInput.value, title: titleInput.value }),
    destroyYjs: () => {},
    fetch: async () => ({ ok: true }),
    updatePeers: () => {},
    updatePeersLink: () => {},
    safeLocalStorageRemove: () => {},
    updateRoomUrl: () => {},
    setPrivacyChoice: () => {},
    setHostAway: () => {},
    updateEditable: () => {},
    renderPreview: () => { preview.text = markdownInput.value; },
    announceNote: () => note("announceNote"),
    setView: (view) => note(`setView ${view}`),
    loadRecentRooms: async () => {},
  };
  const run = new Function("elements", "calls", `
    const { ${Object.keys(elements).join(", ")} } = elements;
    const { ${Object.keys(calls).join(", ")} } = calls;
    const ACTIVE_ROOM_STATUS_KEY = "p2pmd-active-room-status";
    let currentRoomKey = ${JSON.stringify(KEY)};
    let currentRoomUrl = "http://127.0.0.1:65111";
    let currentRole = "host";
    let currentPeerList = [];
    let peerActivityLog = [];
    let savedYjsState = null;
    let hostReachable = true;
    let seededFromHost = true;
    let isLocalTyping = false;
    let lastPresencePayload = "";
    let pendingUpdate = null;
    let eventSource = null;
    let reconnectTimer = null;
    let saveTimer = null;
    let sendTimer = null;
    let sendUpdateTimer = null;
    let flushRetryTimer = null;
    let presenceSendTimer = null;
    let typingResetTimer = null;
    ${fn("async function disconnectRoom() {")}
    return { disconnectRoom, room: () => currentRoomKey };
  `);
  return { ...run(elements, calls), elements, preview, steps, kept };
}

describe("leaving a note with Disconnect", () => {
  it("keeps the note as it was, then leaves nothing of it in the editor", async () => {
    const p = page();
    await p.disconnectRoom();
    assert.equal(p.room(), null);
    // Its text and its title are kept before anything is emptied.
    assert.deepEqual(p.kept, [
      { where: "local", key: KEY, text: NOTE },
      { where: "room", text: NOTE },
      { where: "copy", key: KEY, text: NOTE },
      { where: "draft", text: NOTE, title: TITLE },
    ]);
    // Then the editor, its preview and the title box are empty, as after a
    // reload, so the next note opens on nothing of this one.
    assert.equal(p.elements.markdownInput.value, "");
    assert.equal(p.elements.titleInput.value, "");
    assert.equal(p.preview.text, "");
    // Already so when the page is told the note is left (the outline and
    // Local AI follow) and when the start screen comes.
    assert.deepEqual(p.steps, [
      { step: "announceNote", text: "", title: "", preview: "" },
      { step: "setView setup", text: "", title: "", preview: "" },
    ]);
  });
});
