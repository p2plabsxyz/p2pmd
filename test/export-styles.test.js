// Export PDF printed a note's tables as loose words, with nothing between the
// rows and columns, and a research paper's list of cited links under a heading
// larger than every other.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../p2p.js", import.meta.url), "utf8");
const styles = await readFile(new URL("../styles.css", import.meta.url), "utf8");
const start = app.indexOf("const publishCSS = `");
const publishCSS = app.slice(start, app.indexOf("`;", start));

describe("Export PDF", () => {
  it("prints a note's tables with their lines and a header row", () => {
    assert.match(publishCSS, /th,\s+td \{\s+border: 1px solid #c9ccd1;/);
    assert.match(publishCSS, /th \{\s+background: #f2f3f5;/);
    // A long table repeats its header on every page.
    assert.match(publishCSS, /thead \{\s+display: table-header-group;/);
  });

  // A timesheet printed its Date, Time In and Time Out columns a letter or
  // two a line ("Da/te", "8:/00/A/M"): its cells could break anywhere, so the
  // table gave nearly all the page to the long Task column.
  it("keeps the words in a table's cells whole, so short columns keep their width", () => {
    const cells = publishCSS.slice(publishCSS.indexOf("  th,\n  td {"), publishCSS.indexOf("}", publishCSS.indexOf("  th,\n  td {")));
    assert.match(cells, /overflow-wrap: break-word;/);
    assert.match(cells, /min-width: 7ch;/);
    assert.doesNotMatch(cells, /anywhere/);
    // Only a link or code, which can be one long word, breaks anywhere.
    assert.match(publishCSS, /th a,\s+th code,\s+td a,\s+td code \{\s+overflow-wrap: anywhere;/);
    // A screen scrolls a wide table; paper keeps it to the page.
    assert.match(publishCSS, /@media screen \{\s+table \{\s+display: block;\s+overflow-x: auto;/);
  });

  it("gives a paper's list of cited links a heading like its others", () => {
    assert.match(app, /body\.ieee-paper \.ieee-columns > div > h2:first-child \{\s+font-size: 1\.17em;/);
    assert.match(styles, /#markdownPreview\.markdown-preview--ieee \.ieee-columns > div > h2:first-child \{\s+font-size: 1\.17em;/);
  });

  // A table of ten columns in a paper ran over the next column's text: every
  // cell kept a note's room for a date.
  it("keeps a paper's table to its column", () => {
    const start = app.indexOf("const ieeePaperCSS = `");
    const paperCSS = app.slice(start, app.indexOf("`;", start));
    assert.match(paperCSS, /body\.ieee-paper th,\s+body\.ieee-paper td \{[^}]*min-width: 0;[^}]*padding: 2px 4px;/);
  });
});
