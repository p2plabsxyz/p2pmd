// A note looks the same in the preview and in Export PDF: one set of styles
// (note-styles.js) for both, and for Export HTML and Publish. Export PDF
// printed a note's tables as loose words, and the preview had other fonts,
// sizes and spacing; pictures and long code ran past the PDF's page, which
// then printed the whole note smaller.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { NOTE_CSS, NOTE_PAGE_CSS, NOTE_PRINT_WIDTH, MIN_TABLE_ZOOM, tableZoom } from "../note-styles.js";
import { PAPER_PAGES_CSS } from "../paper-pages.js";

const app = await readFile(new URL("../p2p.js", import.meta.url), "utf8");
const editor = await readFile(new URL("../noteEditor.js", import.meta.url), "utf8");
const page = await readFile(new URL("../index.html", import.meta.url), "utf8");
const styles = await readFile(new URL("../styles.css", import.meta.url), "utf8");

describe("A note's look", () => {
  it("is one set of styles for the preview, Export PDF and Publish", () => {
    assert.match(page, /<div id="markdownPreview" class="p2pmd-note"><\/div>/);
    assert.match(editor, /style\.textContent = NOTE_CSS;/);
    assert.match(app, /const publishCSS = `[\s\S]*\$\{NOTE_CSS\}[\s\S]*`;/);
    assert.match(app, /class="p2pmd-note\$\{useIEEE \? ' ieee-paper' : ''\}"/);
    // The preview has none of its own for a note's contents any more.
    assert.doesNotMatch(styles, /#markdownPreview (h1|ul|li|pre|code|\.katex) /);
    assert.doesNotMatch(styles, /#markdownPreview:not\(\.markdown-preview--ieee\) (table|th|td)/);
  });

  it("gives the note's elements their own spacing back from the editor's reset", () => {
    assert.match(NOTE_CSS, /\.p2pmd-note :where\(\*:not\(\.katex, \.katex \*\)\) \{\s+margin: revert;\s+padding: revert;\s+box-sizing: revert;\s+font-family: inherit;/);
  });

  it("prints tables with their lines and a header row", () => {
    assert.match(NOTE_CSS, /\.p2pmd-note th,\s+\.p2pmd-note td \{\s+border: 1px solid #c9ccd1;/);
    assert.match(NOTE_CSS, /\.p2pmd-note th \{\s+background: #f2f3f5;/);
    assert.match(NOTE_CSS, /\.p2pmd-note thead \{\s+display: table-header-group;/);
  });

  // A timesheet printed its Date, Time In and Time Out columns a letter or
  // two a line ("Da/te", "8:/00/A/M").
  it("keeps the words in a table's cells whole, so short columns keep their width", () => {
    const cells = NOTE_CSS.slice(NOTE_CSS.indexOf(".p2pmd-note th,\n.p2pmd-note td {"), NOTE_CSS.indexOf("}", NOTE_CSS.indexOf(".p2pmd-note th,\n.p2pmd-note td {")));
    assert.match(cells, /overflow-wrap: break-word;/);
    assert.match(cells, /min-width: 7ch;/);
    assert.doesNotMatch(cells, /anywhere/);
    assert.match(NOTE_CSS, /\.p2pmd-note th a,\s+\.p2pmd-note th code,\s+\.p2pmd-note td a,\s+\.p2pmd-note td code \{\s+overflow-wrap: anywhere;/);
    // A screen scrolls a wide table; paper keeps it to the page.
    assert.match(NOTE_CSS, /@media screen \{\s+\.p2pmd-note:not\(\.p2pmd-note--paper\) table \{\s+display: block;\s+overflow-x: auto;/);
  });

  it("keeps pictures, code and long words to the page", () => {
    assert.match(NOTE_CSS, /\.p2pmd-note img \{\s+max-width: 100%;\s+height: auto;/);
    assert.match(NOTE_CSS, /\.p2pmd-note pre,\s+\.p2pmd-note pre code \{\s+white-space: pre-wrap;\s+overflow-wrap: anywhere;/);
    assert.match(NOTE_CSS, /\.p2pmd-note \{[^}]*overflow-wrap: break-word;/);
  });

  // A table too wide for the page made Chromium print the whole note smaller.
  it("makes only a table that is too wide for the page smaller in the PDF", () => {
    assert.equal(NOTE_PRINT_WIDTH, 816 - 2 * 38.4 - 2 * 32);
    assert.match(NOTE_PAGE_CSS, /@page \{ size: Letter; margin: 0\.4in; \}/);
    assert.equal(tableZoom(600, NOTE_PRINT_WIDTH), 1);
    assert.equal(tableZoom(NOTE_PRINT_WIDTH * 2, NOTE_PRINT_WIDTH), 0.5);
    // Past half its size it would still go past the page: its columns share
    // the page instead, as on the phone.
    assert.equal(tableZoom(NOTE_PRINT_WIDTH * 4, NOTE_PRINT_WIDTH), 0);
    assert.equal(MIN_TABLE_ZOOM, 0.5);
    assert.match(NOTE_CSS, /\.p2pmd-note table\.p2pmd-table-wrap \{\s+table-layout: fixed;\s+width: 100%;/);
    assert.match(NOTE_CSS, /\.p2pmd-note table\.p2pmd-table-wrap :is\(th, td\) \{\s+min-width: 0;\s+overflow-wrap: anywhere;/);
    assert.match(app, /if \(forPdf && !useIEEE\) rendered = fitNoteTables\(rendered\);/);
    assert.match(app, /return buildPublishHtml\(markdown, \{ forPdf: true \}\);/);
  });
});

describe("A paper's look", () => {
  it("gives a paper's list of cited links a heading like its others", () => {
    assert.match(app, /body\.ieee-paper \.ieee-columns > div > h2:first-child \{\s+font-size: 1\.17em;/);
    assert.match(PAPER_PAGES_CSS, /\.ieee-page-stack \.ieee-preview-column > div > h2:first-child \{ margin: 0\.14in 0 0\.04in; font-size: 1\.17em;/);
  });

  // A table of ten columns in a paper ran over the next column's text.
  it("keeps a published paper's table to its column", () => {
    const start = app.indexOf("const ieeePaperCSS = `");
    const paperCSS = app.slice(start, app.indexOf("`;", start));
    assert.match(paperCSS, /body\.ieee-paper th,\s+body\.ieee-paper td \{[^}]*min-width: 0;[^}]*padding: 2px 4px;/);
  });
});
