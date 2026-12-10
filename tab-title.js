// What the browser tab says. Every tab of P2PMD said "P2P Markdown", so two
// notes open side by side could not be told apart.
//
// In a note: the document title typed for it, as its exported file is named
// (getExportFileName in p2p.js), or else its own name, made as the notes list
// makes it (note-title.js). Off a note, or in one with nothing in it yet: the
// app's name, as index.html has it.
import { p2pmdNoteTitle } from "./note-title.js";

export const P2PMD_APP_TITLE = "P2P Markdown";

// Long enough to tell two notes apart, short enough for a tab.
const MAX_TAB_TITLE_LENGTH = 48;

export function p2pmdTabTitle({ inNote = false, title = "", content = "" } = {}) {
  if (!inNote) return P2PMD_APP_TITLE;
  const typed = String(title || "").replace(/\s+/g, " ").trim();
  const name = typed.length > MAX_TAB_TITLE_LENGTH
    ? `${typed.slice(0, MAX_TAB_TITLE_LENGTH).trimEnd()}...`
    : typed;
  return name || p2pmdNoteTitle(content) || P2PMD_APP_TITLE;
}
