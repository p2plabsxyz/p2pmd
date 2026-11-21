// The start screen listed the last five notes, built once when the page
// loaded, so a note just left only showed up after a reload. It lists every
// note now, with a search box once there are many, as the phone does.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  collectRecentNotes,
  filterRecentNotes,
  isPrivateNoteKey,
  pageOfNotes,
  RECENT_PAGE_SIZE,
  RECENT_SEARCH_AFTER,
  shortNoteKey,
} from "../recent-notes.js";

const app = await readFile(new URL("../p2p.js", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const privateKey = `hs://s000${"a".repeat(64)}`;
const publicKey = `hs://0000${"b".repeat(64)}`;

describe("recent notes", () => {
  it("lists each note once, newest first, all of them", () => {
    const states = [];
    for (let i = 0; i < 12; i++) states.push({ key: `hs://s000${String(i).padStart(64, "0")}`, savedAt: i });
    // The same note under another spelling of its key, saved later.
    states.push({ key: states[0].key, savedAt: 100, hosted: true });
    const notes = collectRecentNotes(states);
    assert.equal(notes.length, 12);
    assert.deepEqual(notes[0], { key: states[0].key, savedAt: 100, hosted: true });
    assert.deepEqual(notes.slice(1).map((note) => note.savedAt), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    assert.doesNotMatch(app, /rooms\.slice\(0, 5\)/);
  });

  it("leaves out notes taken off the list until they are opened again", () => {
    const hidden = { key: privateKey, savedAt: 5, hiddenFromRecents: true };
    assert.deepEqual(collectRecentNotes([hidden, { key: publicKey, savedAt: 1 }]).map((note) => note.key), [publicKey]);
    // Opening it saves a fresh state, without the mark.
    assert.equal(collectRecentNotes([hidden, { key: privateKey, savedAt: 9 }]).length, 1);
    assert.equal(collectRecentNotes([null, {}, { key: "" }, "nonsense"]).length, 0);
    const forget = app.slice(app.indexOf("function forgetRecentRoom("), app.indexOf("// A file opened with P2PMD"));
    assert.match(forget, /hiddenFromRecents: true/);
    assert.match(forget, /goes off this list\. The note itself stays in the room and in Settings > P2P Data\./);
  });

  it("searches names and keys, and shows the box past ten notes", () => {
    const notes = [
      { key: privateKey, label: "Note - Test Book Club" },
      { key: publicKey, label: "Note - Test Garden" },
    ];
    assert.deepEqual(filterRecentNotes(notes, "BOOK").map((note) => note.key), [privateKey]);
    assert.deepEqual(filterRecentNotes(notes, "bbbb").map((note) => note.key), [publicKey]);
    assert.equal(filterRecentNotes(notes, "  ").length, 2);
    assert.equal(filterRecentNotes(notes, "zzz").length, 0);
    assert.equal(RECENT_SEARCH_AFTER, 10);
    assert.match(app, /roomHistorySearch\?\.classList\.toggle\("hidden", recentRooms\.length <= RECENT_SEARCH_AFTER\)/);
    assert.match(html, /id="room-history-empty"[^>]*>No notes by that name\.</);
  });

  // Past about ten notes the list was one long scroll.
  it("shows ten at a time past ten, with pages, and searches all of them", () => {
    const notes = Array.from({ length: 23 }, (_, i) => ({ key: `hs://s000${String(i).padStart(64, "0")}`, label: `Note - Trip ${i}` }));
    assert.equal(RECENT_PAGE_SIZE, 10);
    assert.deepEqual(pageOfNotes(notes, 1).notes.map((n) => n.label), notes.slice(0, 10).map((n) => n.label));
    assert.equal(pageOfNotes(notes, 3).notes.length, 3);
    assert.equal(pageOfNotes(notes, 3).pages, 3);
    // Out of range comes back in range: a search with fewer pages, a note taken off.
    assert.equal(pageOfNotes(notes, 9).page, 3);
    assert.equal(pageOfNotes(notes, 0).page, 1);
    assert.equal(pageOfNotes(notes.slice(0, 10), 2).pages, 1);
    assert.deepEqual(pageOfNotes([], 1), { notes: [], page: 1, pages: 1 });
    // The search looks through every note, then pages what it found.
    const found = filterRecentNotes(notes, "Trip 2");
    assert.deepEqual(pageOfNotes(found, 1).notes.map((n) => n.label), ["Note - Trip 2", "Note - Trip 20", "Note - Trip 21", "Note - Trip 22"]);
    const render = app.slice(app.indexOf("function renderRecentRooms()"), app.indexOf("function forgetRecentRoom("));
    assert.match(render, /const view = pageOfNotes\(shown, recentPage\);/);
    assert.match(render, /roomHistoryPages\?\.classList\.toggle\("hidden", view\.pages <= 1\);/);
    assert.match(render, /roomHistoryList\.replaceChildren\(\.\.\.view\.notes\.map/);
    assert.match(app, /roomHistorySearch\?\.addEventListener\("input", \(\) => \{\n  recentPage = 1;/);
    assert.match(html, /<nav id="room-history-pages" class="history-pages hidden" aria-label="Pages of recent notes">/);
  });

  it("marks private and public notes and says what opening one does", () => {
    assert.equal(isPrivateNoteKey(privateKey), true);
    assert.equal(isPrivateNoteKey(publicKey), false);
    assert.equal(shortNoteKey(privateKey), `s000${"a".repeat(16)}...`);
    const render = app.slice(app.indexOf("function renderRecentRooms()"), app.indexOf("function forgetRecentRoom("));
    assert.match(render, /icon\.innerHTML = isPrivate \? SETUP_ICONS\.shield : SETUP_ICONS\.globe;/);
    assert.match(render, /const action = note\.hosted \? "Reopen" : "Join";/);
    // A note's name is written as text, never as markup.
    assert.match(render, /label\.textContent = name;/);
    assert.doesNotMatch(render, /innerHTML = (?!isPrivate)/);
  });

  it("is up to date the moment a note is left", () => {
    const leave = app.slice(app.indexOf("async function disconnectRoom()"), app.indexOf("function toggleTitleInput()"));
    assert.match(leave, /setView\("setup"\);\s*await loadRecentRooms\(\);\s*\}\s*$/);
  });
});
