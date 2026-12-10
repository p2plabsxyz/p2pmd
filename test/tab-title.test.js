// Every P2PMD tab said "P2P Markdown", so two notes open in two tabs could
// not be told apart. The tab now says which note is open.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { P2PMD_APP_TITLE, p2pmdTabTitle } from "../tab-title.js";
import { p2pmdNoteTitle } from "../note-title.js";

const app = await readFile(new URL("../p2p.js", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

// A function of the page, whole, from its first line to its closing brace.
const fn = (head) => {
  const from = app.indexOf(head);
  assert.notEqual(from, -1, head);
  const to = app.indexOf("\n}\n", from);
  assert.notEqual(to, -1, head);
  return app.slice(from, to + 2);
};

const NOTE = "# Lisbon Saturday Plan\n\nMorning: a walk up to the castle.";

describe("the tab's title", () => {
  it("is the app's name off a note, as the page starts with", () => {
    assert.match(html, new RegExp(`<title>${P2PMD_APP_TITLE}</title>`));
    assert.equal(p2pmdTabTitle(), P2PMD_APP_TITLE);
    assert.equal(p2pmdTabTitle({ inNote: false, content: NOTE, title: "Trip" }), P2PMD_APP_TITLE);
  });

  it("is the note's own name in a note, as the notes list makes it", () => {
    assert.equal(p2pmdTabTitle({ inNote: true, content: NOTE }), "Lisbon Saturday Plan");
    const generic = "# Notes\n\n## Granite Lake weekend\n\n- Tent";
    assert.equal(p2pmdTabTitle({ inNote: true, content: generic }), p2pmdNoteTitle(generic));
    assert.equal(p2pmdTabTitle({ inNote: true, content: "- Bread\n- Milk\n- Eggs" }), "Bread, Milk, Eggs");
  });

  it("is the document title when one is typed, as the exported file is named", () => {
    assert.equal(p2pmdTabTitle({ inNote: true, content: NOTE, title: "  Trip \n plan " }), "Trip plan");
    const long = "A title typed for this note that goes on far longer than any tab shows";
    const shown = p2pmdTabTitle({ inNote: true, content: NOTE, title: long });
    assert.ok(shown.endsWith("...") && shown.length <= 51, shown);
  });

  it("is the app's name in a note with nothing in it yet", () => {
    assert.equal(p2pmdTabTitle({ inNote: true, content: "" }), P2PMD_APP_TITLE);
    assert.equal(p2pmdTabTitle({ inNote: true, content: "\n\n", title: "   " }), P2PMD_APP_TITLE);
  });

  it("follows the page: each view, each render, and the document title as it is typed", () => {
    assert.match(app, /import \{ p2pmdTabTitle \} from "\.\/tab-title\.js";/);
    assert.match(fn("function setView(view) {"), /\n  syncTabTitle\(\);\n\}/);
    assert.match(app, /document\.addEventListener\("p2pmd:rendered", syncTabTitle\);/);
    const typing = app.slice(app.indexOf('titleInput.addEventListener("input"'));
    assert.match(typing.slice(0, typing.indexOf("});")), /syncTabTitle\(\);/);
  });

  it("is set from the editor the page shows, and only when it changes", () => {
    const run = (hidden, value, title, current = "") => {
      let writes = 0;
      const document = {
        get title() { return current; },
        set title(next) { current = next; writes += 1; },
      };
      const editorPage = { classList: { contains: (name) => name === "hidden" && hidden } };
      // eslint-disable-next-line no-new-func
      const sync = new Function("p2pmdTabTitle", "document", "editorPage", "titleInput", "markdownInput",
        `${fn("function syncTabTitle() {")}\nreturn syncTabTitle;`)(p2pmdTabTitle, document, editorPage, { value: title }, { value });
      sync();
      return { title: current, writes };
    };
    assert.deepEqual(run(false, NOTE, ""), { title: "Lisbon Saturday Plan", writes: 1 });
    assert.deepEqual(run(true, NOTE, ""), { title: P2PMD_APP_TITLE, writes: 1 });
    assert.deepEqual(run(false, NOTE, "", "Lisbon Saturday Plan"), { title: "Lisbon Saturday Plan", writes: 0 });
  });
});
