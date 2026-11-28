// Notes for AI Chat's agents: listing them, reading one, and writing one,
// with this app's own storage and nothing else.
//
// PeerSky calls these from outside the page (notes-transfer-page.js), after
// the person allowed the change in AI Chat. Nothing here asks anyone: the
// asking is PeerSky's, and it is done before a write gets here.
//
// A note has no name of its own, only its text. For an agent a note's name
// is its own heading (the first heading of the highest level), and for a
// note with no heading what the list on the start screen calls it. Names are
// compared without their markdown, in any capitals. A note an agent makes
// starts with its name as a heading, so the name holds as the note grows.
//
// A note is kept in three places, and opening one reads them in this order
// (p2p.js rehostRoom): the editor's draft on the drafts drive, when it has
// the note's history; the note's copy on that drive; then the text in this
// page's storage. A change that only reached the last one would be lost the
// next time the note opens, so a note that has been opened before is written
// to all three, the drive first, and the write fails as a whole when the
// drive does not take it.

import { p2pmdNoteHeading, p2pmdNoteTitle } from "./note-title.js";
import { canonicalNoteKey, isPrivateNoteKey } from "./notes-transfer.js";

const ROOM_STATE_PREFIX = "p2pmd-room-";
const ROOM_CONTENT_PREFIX = "p2pmd-room-content-";
// Kept under the same prefix as the room states, and never one of them.
const NOT_ROOM_STATES = [ROOM_CONTENT_PREFIX, "p2pmd-room-line-attributions-", "p2pmd-room-local-line-attributions-"];

// The longest name a note can be asked for by, as the agent's tools take it.
export const MAX_NOTE_NAME = 120;
// The most text an agent's write leaves in a note: well under what a note
// can hold, so a note an agent keeps adding to stays one a person can open.
export const MAX_NOTE_TEXT = 2 * 1024 * 1024;
// Notes listed for an agent.
export const MAX_LISTED_NOTES = 500;

/** A note's name for an agent: its heading, else what the list calls it. "" when it has neither. */
export function agentNoteName(text) {
  return (p2pmdNoteHeading(text) || p2pmdNoteTitle(text)).slice(0, MAX_NOTE_NAME).trim();
}

/** A name as a heading would read it, to compare with: "" for one that cannot name a note. */
export function sameNameKey(name) {
  const line = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NOTE_NAME);
  if (!line) return "";
  return p2pmdNoteHeading(`# ${line}`).toLocaleLowerCase();
}

/** The text of a note named `name`: with the name as its heading, unless it reads that already. */
export function textNamed(name, text) {
  const body = String(text ?? "");
  const wanted = sameNameKey(name);
  if (wanted && sameNameKey(agentNoteName(body)) === wanted && p2pmdNoteHeading(body)) return body;
  const line = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NOTE_NAME);
  return body.trim() ? `# ${line}\n\n${body}` : `# ${line}\n`;
}

/**
 * Every note this device knows, each once, newest first:
 * [{ key, name, savedAt, hosted, shared, chars }]. hosted: this device can
 * host it (it made it, or holds its copy). shared: it is on more than one
 * of the person's devices. A note with no text here has no name.
 */
export function listAgentNotes(storage) {
  return [...readRoomStates(storage).values()]
    .sort((left, right) => right.savedAt - left.savedAt)
    .slice(0, MAX_LISTED_NOTES)
    .map(({ key, state, savedAt }) => {
      const text = readContent(storage, key);
      return {
        key,
        name: text ? agentNoteName(text) : "",
        savedAt,
        hosted: isHosted(state),
        shared: state.shared === true,
        chars: text ? text.length : 0,
      };
    });
}

/** The notes named `name`, newest first. */
export function findAgentNotes(storage, name) {
  const wanted = sameNameKey(name);
  if (!wanted) return [];
  return listAgentNotes(storage).filter((note) => note.name && sameNameKey(note.name) === wanted);
}

/** One note by its key: { key, name, text, hosted, shared }, or null. */
export function readAgentNote(storage, noteKey) {
  const key = canonicalNoteKey(noteKey);
  const entry = key ? readRoomStates(storage).get(key) : null;
  if (!entry) return null;
  const text = readContent(storage, key);
  return {
    key,
    name: text ? agentNoteName(text) : "",
    text: text ?? "",
    hosted: isHosted(entry.state),
    shared: entry.state.shared === true,
  };
}

/**
 * A new private note with this text, hosted from this device the first time
 * it is opened. False when the key is not a private note's or is taken, and
 * when the text would not be found again under `name`.
 */
export function createAgentNote(storage, noteKey, text, { name, now = Date.now() } = {}) {
  const key = canonicalNoteKey(noteKey);
  if (!key || !isPrivateNoteKey(key) || typeof text !== "string" || text.length > MAX_NOTE_TEXT) return false;
  const wanted = sameNameKey(name);
  if (!wanted || sameNameKey(agentNoteName(text)) !== wanted) return false;
  if (readRoomStates(storage).has(key) || readContent(storage, key) !== null) return false;
  if (!safeSet(storage, `${ROOM_CONTENT_PREFIX}${key}`, text)) return false;
  writeState(storage, key, { key, savedAt: now, creator: true, secure: true });
  return true;
}

/**
 * Replaces the text of a note this device keeps, everywhere it is kept.
 * drive: { read(key, kind) -> { found, text, failed }, write(key, kind, text)
 * -> boolean } over the drafts drive (notes-transfer-page.js). Returns
 * { ok } or { ok: false, reason }: "missing" (no such note here), "guest"
 * (this device only joined it), "too-long", or "drive" (the drafts drive
 * did not take it, and nothing was changed here).
 */
export async function writeAgentNote(storage, noteKey, text, { drive, now = Date.now(), local = false } = {}) {
  const key = canonicalNoteKey(noteKey);
  const entry = key ? readRoomStates(storage).get(key) : null;
  if (!entry) return { ok: false, reason: "missing" };
  if (typeof text !== "string" || text.length > MAX_NOTE_TEXT) return { ok: false, reason: "too-long" };
  // local: the note is open now and the change already went to everyone in
  // it. Only this device's own text of it is brought up to date.
  if (!local) {
    if (!isHosted(entry.state)) return { ok: false, reason: "guest" };
    if (!drive) return { ok: false, reason: "drive" };
    // The editor's draft first: one that still had the note's history would
    // win over the copy when the note opens, and bring the old text back.
    let kept = {};
    try {
      const draft = await drive.read(key, "draft");
      if (draft?.failed) return { ok: false, reason: "drive", at: "read" };
      if (draft?.found) {
        const data = JSON.parse(draft.text);
        if (data && typeof data === "object") {
          if (typeof data.title === "string") kept.title = data.title;
          if (typeof data.protocol === "string") kept.protocol = data.protocol;
        }
      }
    } catch {
      kept = {};
    }
    const payload = JSON.stringify({ ...kept, content: text, updatedAt: now, roomKey: key });
    let saved = false;
    try {
      saved = (await drive.write(key, "draft", payload)) === true && (await drive.write(key, "copy", text)) === true;
    } catch {
      saved = false;
    }
    if (!saved) return { ok: false, reason: "drive", at: "write" };
  }
  const name = contentName(storage, key);
  if (!safeSet(storage, name, text)) return { ok: false, reason: "drive" };
  writeState(storage, key, { ...entry.state, key: entry.state.key || key, savedAt: now });
  return { ok: true };
}

// Each note once, by its hs:// key, with the newest state stored for it. A
// state is written under the key with and without hs://, and either is the
// same note.
function readRoomStates(storage) {
  const states = new Map();
  for (const name of storageKeys(storage)) {
    if (!name.startsWith(ROOM_STATE_PREFIX) || NOT_ROOM_STATES.some((prefix) => name.startsWith(prefix))) continue;
    let state;
    try {
      state = JSON.parse(safeGet(storage, name) || "null");
    } catch {
      continue;
    }
    if (!state || typeof state !== "object" || Array.isArray(state)) continue;
    const key = canonicalNoteKey(state.key);
    if (!key) continue;
    const savedAt = timestamp(state.savedAt);
    const existing = states.get(key);
    if (!existing || savedAt > existing.savedAt) states.set(key, { key, state, savedAt });
  }
  return states;
}

function writeState(storage, key, state) {
  const payload = JSON.stringify(state);
  for (const name of [key, key.slice("hs://".length)]) {
    safeSet(storage, `${ROOM_STATE_PREFIX}${name}`, payload);
  }
}

function readContent(storage, key) {
  for (const name of [key, key.slice("hs://".length)]) {
    const value = safeGet(storage, `${ROOM_CONTENT_PREFIX}${name}`);
    if (typeof value === "string") return value;
  }
  return null;
}

// Where a note's text is kept here: under the spelling of its key it is
// under already, else its hs:// one, as the editor writes it.
function contentName(storage, key) {
  const bare = `${ROOM_CONTENT_PREFIX}${key.slice("hs://".length)}`;
  const full = `${ROOM_CONTENT_PREFIX}${key}`;
  return typeof safeGet(storage, full) !== "string" && typeof safeGet(storage, bare) === "string" ? bare : full;
}

// The same test the editor uses to decide whether to host a note again.
function isHosted(state) {
  return Boolean(state.hosted || state.isHosted || state.creator);
}

function storageKeys(storage) {
  const names = [];
  try {
    for (let index = 0; index < storage.length; index++) {
      const name = storage.key(index);
      if (typeof name === "string") names.push(name);
    }
  } catch {}
  return names;
}

function timestamp(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : 0;
}

function safeGet(storage, name) {
  try {
    return storage.getItem(name);
  } catch {
    return null;
  }
}

function safeSet(storage, name, value) {
  try {
    storage.setItem(name, value);
    return true;
  } catch {
    return false;
  }
}
