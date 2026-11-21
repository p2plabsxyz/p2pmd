// Edit, Split and Preview, as in HackMD (#33): the editor alone by default,
// so the preview no longer takes half the page, and a bar between the two in
// Split that stays where it was dragged.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  VIEWS,
  DEFAULT_VIEW,
  readView,
  saveView,
  clampSplit,
  readSplit,
  saveSplit,
  splitAt,
  splitForKey,
  splitColumns,
  readOutlineOpen,
  saveOutlineOpen,
  SPLIT_MIN,
  SPLIT_MAX
} from "../view-mode.js";

function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
}

describe("the view", () => {
  it("is Edit until another is picked, then that one", () => {
    const storage = memoryStorage();
    assert.equal(DEFAULT_VIEW, "edit");
    assert.deepEqual(VIEWS, ["edit", "split", "preview"]);
    assert.equal(readView(storage), "edit");
    saveView(storage, "preview");
    assert.equal(readView(storage), "preview");
    storage.setItem("p2pmd-view", "sideways");
    assert.equal(readView(storage), "edit");
    assert.equal(readView(null), "edit");
  });

  it("starts in Edit on the page itself, the preview hidden", async () => {
    const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
    const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
    assert.match(html, /<section id="editor-panel" data-view="edit">/);
    assert.match(html, /<button type="button" data-view="edit" aria-pressed="true"/);
    assert.match(css, /#editor-panel\[data-view="edit"\] > #preview-container,\s+#editor-panel\[data-view="preview"\] > #editor-left-column,/);
    // The bar is a separator a keyboard can move too.
    assert.match(html, /id="split-divider"\s+role="separator"\s+tabindex="0"\s+aria-orientation="vertical"/);
    assert.match(html, /<script type="module" src="\.\/layout\.js"><\/script>/);
  });
});

describe("the bar between the editor and the preview", () => {
  it("halves the width at first, and keeps where it was dragged", () => {
    const storage = memoryStorage();
    assert.equal(readSplit(storage), 0.5);
    saveSplit(storage, 0.7);
    assert.equal(readSplit(storage), 0.7);
    storage.setItem("p2pmd-split", "lots");
    assert.equal(readSplit(storage), 0.5);
  });

  it("follows the pointer, short of either edge", () => {
    assert.equal(splitAt(700, 100, 1000), 0.6);
    assert.equal(splitAt(0, 100, 1000), SPLIT_MIN);
    assert.equal(splitAt(5000, 100, 1000), SPLIT_MAX);
    assert.equal(splitAt(300, 100, 0), 0.5);
    assert.equal(clampSplit(NaN), 0.5);
  });

  it("moves with the arrow keys, Home and End, and Enter halves it again", () => {
    assert.equal(splitForKey(0.5, "ArrowLeft"), 0.48);
    assert.equal(splitForKey(0.5, "ArrowRight"), 0.52);
    assert.equal(splitForKey(0.5, "Home"), SPLIT_MIN);
    assert.equal(splitForKey(0.5, "End"), SPLIT_MAX);
    assert.equal(splitForKey(0.3, "Enter"), 0.5);
    assert.equal(splitForKey(SPLIT_MIN, "ArrowLeft"), SPLIT_MIN);
    assert.equal(splitForKey(0.5, "a"), null);
  });

  it("sets the two columns' shares", () => {
    assert.deepEqual(splitColumns(0.5), { editor: "500fr", preview: "500fr" });
    assert.deepEqual(splitColumns(0.703), { editor: "703fr", preview: "297fr" });
  });
});

describe("the outline", () => {
  it("is open until someone closes it", () => {
    const storage = memoryStorage();
    assert.equal(readOutlineOpen(storage), true);
    saveOutlineOpen(storage, false);
    assert.equal(readOutlineOpen(storage), false);
    saveOutlineOpen(storage, true);
    assert.equal(readOutlineOpen(storage), true);
  });
});
