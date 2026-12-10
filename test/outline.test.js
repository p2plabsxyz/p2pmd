// The outline beside a note (#33): its headings, nested by level, a click
// away, with the one being read marked.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { headingsOf, outlineTree, currentHeading, outlineShape, matchShown, plainHeading, paneToFollow } from "../outline.js";

const layout = await readFile(new URL("../layout.js", import.meta.url), "utf8");
const editor = await readFile(new URL("../noteEditor.js", import.meta.url), "utf8");

const NOTE = [
  "# Fastest animals",            // 0
  "",
  "## Birds",                     // 2
  "### Peregrine falcon",         // 3
  "Dives at 389 km/h.",
  "```",
  "# not a heading in code",
  "```",
  "### Golden eagle ##",          // 8
  "#### Too deep for the outline",
  "## Land animals",              // 10
  "<!--",
  "## Hidden in a comment",
  "-->",
  "    # indented code",
  "#hashtag",
  "### **Cheetah** and the [lion](https://example.com)", // 16
  "# Sources"                     // 17
].join("\n");

describe("the note's headings", () => {
  it("are #, ## and ### in order, with their lines", () => {
    assert.deepEqual(headingsOf(NOTE).map((h) => [h.level, h.text, h.line]), [
      [1, "Fastest animals", 0],
      [2, "Birds", 2],
      [3, "Peregrine falcon", 3],
      [3, "Golden eagle", 8],
      [2, "Land animals", 10],
      [3, "Cheetah and the lion", 16],
      [1, "Sources", 17]
    ]);
  });

  it("know where their line starts, for the editor to go there", () => {
    for (const h of headingsOf(NOTE)) assert.ok(NOTE.slice(h.offset).startsWith("#"), h.text);
  });

  it("show the words a heading shows in the preview", () => {
    assert.equal(plainHeading("**Bold** _it_ `code` ![pic](a.png) [link](b) $x^2$ <b>tag</b> \\#"), "Bold it code pic link x^2 tag #");
  });

  it("leave out empty headings and a fence that never closes", () => {
    assert.deepEqual(headingsOf("#\n## \n## Kept\n~~~\n# in code to the end"), [{ level: 2, text: "Kept", line: 2, offset: 6 }]);
  });
});

describe("the outline", () => {
  it("nests each heading under the one above it of a higher level", () => {
    const tree = outlineTree(headingsOf(NOTE));
    const shape = (nodes) => nodes.map((n) => (n.children.length ? [n.text, shape(n.children)] : n.text));
    assert.deepEqual(shape(tree), [
      ["Fastest animals", [["Birds", ["Peregrine falcon", "Golden eagle"]], ["Land animals", ["Cheetah and the lion"]]]],
      "Sources"
    ]);
  });

  it("starts at ## for a note that has no #", () => {
    const tree = outlineTree(headingsOf("## One\n### A\n## Two"));
    assert.deepEqual(tree.map((n) => n.text), ["One", "Two"]);
    assert.equal(tree[0].children[0].text, "A");
  });

  it("marks the heading being read: the last one at or above the top line", () => {
    const headings = headingsOf(NOTE);
    assert.equal(currentHeading(headings, 0), 0);
    assert.equal(currentHeading(headings, 5), 2);
    assert.equal(currentHeading(headings, 10), 4);
    assert.equal(currentHeading(headings, 99), 6);
    assert.equal(currentHeading(headingsOf("Intro\n\n# Later"), 0), -1);
    assert.equal(currentHeading([], 3), -1);
  });

  it("is drawn again only when its headings change, not when lines move", () => {
    const before = outlineShape(headingsOf("# A\ntext\n## B"));
    assert.equal(outlineShape(headingsOf("# A\nmore\ntext\n## B")), before);
    assert.notEqual(outlineShape(headingsOf("# A\n## B\n## C")), before);
  });

  it("finds a heading in a preview with no line numbers, by its words and which one it is", () => {
    const headings = headingsOf("# Notes\n## Intro\n## Intro\n## End");
    // A paper's preview adds its own "References" heading at the end.
    const shown = ["Notes", "Intro", "Intro", "End", "References"];
    assert.equal(matchShown(headings, 1, shown), 1);
    assert.equal(matchShown(headings, 2, shown), 2);
    assert.equal(matchShown(headings, 3, shown), 3);
    assert.equal(matchShown(headings, 9, shown), -1);
    assert.equal(matchShown(headings, 3, ["Notes"]), -1);
  });
});

// "For the editor it works but for the preview it doesn't": in Split the
// outline went by the editor's top line, so scrolling the preview by hand
// moved nothing, and a paper's headings were looked for before its pages
// were laid out, so in Preview none was ever marked.
describe("the heading being read", () => {
  it("follows the side scrolled last in Split, and the side shown in Edit and Preview", () => {
    assert.equal(paneToFollow("split", "editor"), "editor");
    assert.equal(paneToFollow("split", "preview"), "preview");
    assert.equal(paneToFollow("edit", "preview"), "editor");
    assert.equal(paneToFollow("preview", "editor"), "preview");
  });

  it("takes the preview as scrolled by the person, not when it follows the editor", () => {
    assert.match(layout, /if \(!previewMovedByApp\(\)\) scrolled = "preview";/);
    assert.match(layout, /if \(paneToFollow\(view, scrolled\) === "editor"\)/);
    // Every move the app makes itself goes through one place.
    assert.doesNotMatch(editor, /markdownPreview\.scrollTop = (?!top;)/);
  });

  it("looks for a paper's headings again once its pages are laid out", () => {
    assert.match(editor, /document\.dispatchEvent\(new CustomEvent\("p2pmd:pages"\)\);/);
    assert.match(layout, /document\.addEventListener\("p2pmd:pages", \(\) => \{\s+shownMap = null;/);
  });
});
