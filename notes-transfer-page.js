// What notes-transfer.html runs. PeerSky calls these from outside the page,
// since the notes live in this app's own storage and nowhere else.
import { exportNotes, importNotes } from "./notes-transfer.js";
import { createAgentNote, findAgentNotes, listAgentNotes, readAgentNote, textNamed, writeAgentNote } from "./notes-agent.js";
import { noteCopyPath, openNoteCopy, sealNoteCopy } from "./note-copies.js";
import { fetchBytesWithTimeout } from "./fetch-bytes.js";

// The drafts drive, where this device keeps its own sealed copies of notes
// (note-copies.js), as the editor reads and writes them (p2p.js).
const DRAFT_DRIVE_NAME = "p2pmd-drafts";
// A hyper node that does not answer fails the call in this time, and
// twice() tries it again, as each read and write is held to a time too.
const DRAFT_DRIVE_TIMEOUT = 4000;
let draftDrive = null;

async function draftDriveUrl() {
  if (!draftDrive) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DRAFT_DRIVE_TIMEOUT);
    try {
      const response = await fetch(`hyper://localhost/?key=${encodeURIComponent(DRAFT_DRIVE_NAME)}`, { method: "POST", signal: controller.signal });
      if (!response.ok) throw new Error("The drafts drive did not open");
      const url = (await response.text()).trim();
      if (!url.startsWith("hyper://")) throw new Error("The drafts drive did not open");
      draftDrive = url.endsWith("/") ? url : `${url}/`;
    } finally {
      clearTimeout(timer);
    }
  }
  return draftDrive;
}

// Just after PeerSky starts, the drive may take a few seconds to answer its
// first read: each call is tried twice before it counts as failed.
async function twice(attempt, failed) {
  const first = await attempt();
  if (!failed(first)) return first;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  return attempt();
}

const drive = {
  read(key, kind) {
    return twice(async () => {
      try {
        const response = await fetchBytesWithTimeout(`${await draftDriveUrl()}${await noteCopyPath(key, kind)}`, 8000);
        if (response.ok) return { found: true, text: await openNoteCopy(key, response.bytes) };
        return response.status === 404 ? { found: false, text: "" } : { found: false, text: "", failed: true };
      } catch {
        return { found: false, text: "", failed: true };
      }
    }, (result) => result.failed === true);
  },
  write(key, kind, text) {
    return twice(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch(`${await draftDriveUrl()}${await noteCopyPath(key, kind)}`, {
          method: "PUT",
          body: await sealNoteCopy(key, text),
          headers: { "Content-Type": "application/octet-stream" },
          signal: controller.signal,
        });
        return response.ok;
      } catch {
        return false;
      } finally {
        clearTimeout(timer);
      }
    }, (ok) => ok !== true);
  },
};

window.p2pmdNotes = {
  export: () => exportNotes(localStorage),
  import: (transfer) => importNotes(localStorage, transfer),
  // For AI Chat's agents (notes-agent.js). PeerSky asks the person before
  // any of the writes.
  agent: {
    list: () => listAgentNotes(localStorage),
    find: (name) => findAgentNotes(localStorage, name),
    read: (key) => readAgentNote(localStorage, key),
    named: (name, text) => textNamed(name, text),
    create: (key, text, name) => createAgentNote(localStorage, key, text, { name }),
    write: (key, text, options) => writeAgentNote(localStorage, key, text, { drive, local: options?.local === true }),
  },
};
