// A paper's preview and its Export PDF are the same pages, laid out once
// (paper-pages.js). The preview cut pages its own way with its own styles,
// so a wide table ran over the next column and pages had gaps the PDF did
// not. The pages break as Chromium prints two columns; PeerSky on a phone
// lays its pages out by the same numbers. PeerSky's
// test/integration/p2pmd-paper-pages.e2e.test.js lays a long paper out in
// Electron and prints it.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  COLUMN_GAP,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PAPER_PAGES_CSS,
  PAPER_PRINT_PAGE_CSS,
  TEXT_HEIGHT,
  TEXT_LEFT,
  TEXT_TOP,
  TEXT_WIDTH,
  columnWidth,
  linesToKeep,
  printedPage
} from "../paper-pages.js";

const pages = await readFile(new URL("../paper-pages.js", import.meta.url), "utf8");
const editor = await readFile(new URL("../noteEditor.js", import.meta.url), "utf8");
const app = await readFile(new URL("../p2p.js", import.meta.url), "utf8");
const ipc = await readFile(new URL("../pdf-export-ipc.js", import.meta.url), "utf8");
const styles = await readFile(new URL("../styles.css", import.meta.url), "utf8");

const rule = (selector) => {
  const start = PAPER_PAGES_CSS.indexOf(`${selector} {`);
  assert.ok(start >= 0, selector);
  return PAPER_PAGES_CSS.slice(start, PAPER_PAGES_CSS.indexOf("}", start));
};

describe("A paper's pages", () => {
  it("are A4 with the paper's margins: .625in at the sides, .75in at the top, 1in at the foot", () => {
    assert.equal(PAGE_WIDTH, 794);
    assert.equal(PAGE_HEIGHT, 1123);
    assert.equal(TEXT_LEFT, 60);
    assert.equal(TEXT_TOP, 72);
    assert.equal(TEXT_WIDTH, PAGE_WIDTH - 2 * TEXT_LEFT);
    assert.equal(TEXT_HEIGHT, PAGE_HEIGHT - TEXT_TOP - 96);
    assert.equal(columnWidth(TEXT_WIDTH), (TEXT_WIDTH - COLUMN_GAP) / 2);
  });

  // A long link in the second column reached 731.41 px, and the PDF had the
  // whole paper a little smaller to fit it.
  it("are laid out wider and shown smaller when something reaches past the text box", () => {
    assert.deepEqual(printedPage(TEXT_WIDTH), { width: 674, height: 955, scale: 1 });
    const paper = printedPage(731.4140625);
    assert.equal(paper.width, 732);
    assert.equal(paper.height, 1036);
    assert.equal(paper.scale.toFixed(5), (674 / 731.4140625).toFixed(5));
    assert.equal(printedPage(2000).width, 1011);
  });

  it("keep two lines of a paragraph on each side of a break", () => {
    for (const [lines, fits, kept] of [[3, 2, 2], [4, 3, 2], [4, 2, 2], [5, 4, 3], [5, 3, 3], [2, 1, 0], [3, 1, 0], [6, 5, 4]]) {
      assert.equal(linesToKeep({ fits, lines, first: false }), kept, `${lines} lines, room for ${fits}`);
    }
    assert.equal(linesToKeep({ fits: 1, lines: 30, first: true }), 1);
  });

  it("are the same in the preview and in the PDF", () => {
    // The preview lays them out and shows them, in a shadow root with only
    // their own styles and KaTeX's.
    assert.match(editor, /completed = await layOutPaperPages\(layout, stack, staging, isCurrent\);/);
    assert.match(editor, /pages\.replaceSync\(PAPER_PAGES_CSS\);/);
    assert.match(editor, /host\.attachShadow\(\{ mode: "open" \}\)/);
    // Export PDF prints those pages, or lays them out the same way when the
    // preview is not showing them.
    assert.match(editor, /return await layOutPaperPages\(layout, fresh, staging\) \? pagesForPrint\(fresh\) : null;/);
    assert.match(app, /const pages = await paperPagesHtml\(markdown \|\| ""\);/);
    assert.match(app, /<style>\$\{PAPER_PAGES_CSS\}<\/style>\s+<style>\$\{PAPER_PRINT_PAGE_CSS\}<\/style>/);
    // A page to a sheet of A4, with nothing added around it.
    assert.match(PAPER_PRINT_PAGE_CSS, /@page \{ size: A4; margin: 0; \}/);
    assert.match(ipc, /printOptions\.margins = \{ top: 0, bottom: 0, left: 0, right: 0 \};/);
    // The preview has no styles of its own for them any more.
    assert.doesNotMatch(styles, /\.ieee-preview-page/);
    // A picture that comes after the pages were laid out brings them again.
    assert.match(editor, /layOutAgainWhenPicturesArrive\(stack, markdown\);/);
    assert.match(editor, /stack\.querySelectorAll\("img:not\(\[width\]\)"\)/);
  });

  it("show the page number and \"Made by p2pmd\" at the foot, as the PDF did", () => {
    assert.match(rule(".ieee-page-stack .ieee-page-footer"), /top: 817\.3pt;/);
    assert.match(rule(".ieee-page-stack .ieee-page-number"), /font-size: 10pt;/);
    assert.match(rule(".ieee-page-stack .ieee-made-by"), /font-size: 8pt;/);
    assert.match(pages, /madeBy\.appendChild\(document\.createTextNode\("Made by "\)\);/);
  });

  // Chromium prints a line of math a little taller than it shows it, so a
  // printed column of math ran lower than the preview's.
  it("give math the same height on screen and on paper", () => {
    assert.match(PAPER_PAGES_CSS, /\.ieee-page-stack \.katex \.katex-html \{ line-height: 0; \}/);
  });

  // A table of twelve columns ran over the next column in the preview.
  it("keep a table to its column", () => {
    assert.match(rule(".ieee-page-stack table"), /width: 100%; max-width: 100%;[^}]*font-size: 7pt;/);
    assert.match(rule(".ieee-page-stack :is(th, td)"), /min-width: 0;/);
  });
});

describe("Where a paper's pages break", () => {
  it("never inside math or code", () => {
    assert.match(pages, /const WHOLE_INLINE = "\.katex, \.katex-display, code, kbd, samp";/);
    assert.match(pages, /return \{ container, offset, allowed: !whole \|\| !root\.contains\(whole\) \|\| whole === root \};/);
    assert.match(pages, /while \(count > 0 && !starts\[count - 1\]\.allowed\) count -= 1;/);
  });

  it("keeps a picture on the page of its caption", () => {
    assert.match(pages, /const PICTURES = "img, picture, video, iframe, object, embed";/);
    assert.match(pages, /\/\/ A picture stays on the page of the caption under it\.\s+if \(node\.querySelector\(PICTURES\)\) return null;/);
  });

  it("splits a paragraph between its lines, keeping its markup", () => {
    assert.match(pages, /part\.appendChild\(range\.cloneContents\(\)\);/);
    assert.match(pages, /let count = linesToKeep\(\{ fits: best, lines, first \}\);/);
    assert.match(rule(".ieee-page-stack .ieee-preview-column p.ieee-paper-split"), /text-align-last: justify;/);
  });

  it("splits a list between items, a table between rows and code between lines", () => {
    assert.match(pages, /function splitChildren\(parent, node, limit, first\)/);
    assert.match(pages, /function splitTable\(parent, table, limit\)/);
    assert.match(pages, /if \(head\) copy\.appendChild\(head\.cloneNode\(true\)\);/);
    assert.match(pages, /function splitCode\(parent, pre, limit\)/);
  });

  it("moves a figure, table, code, quote or equation on whole when it fits in the next column", () => {
    assert.match(pages, /const KEEP_WHOLE = "figure, table, pre, blockquote, p\.katex-block, \.ieee-abstract-block";/);
    assert.match(pages, /if \(keepsWhole\(node, topLevel\) && !first\) return null;/);
  });
});
