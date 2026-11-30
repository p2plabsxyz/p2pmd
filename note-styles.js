// How a note looks, in the preview and in what it is exported or published
// as (Export PDF, Export HTML, Publish): one set of styles for all of them,
// so the preview shows what the PDF has. They differed before: other fonts,
// sizes and spacing, a quote with no line beside it in the preview, and
// pictures and code that ran past the page in the PDF, which then printed
// the whole note smaller. A research paper has its own pages
// (paper-pages.js).
//
// Everything is under .p2pmd-note: the preview and an exported page's body
// carry that class. The editor's own styles reset every element's margins
// and padding, so the note's elements take the browser's own back first.

export const NOTE_CSS = `
.p2pmd-note {
  color: #111111;
  font-family: system-ui, -apple-system, sans-serif;
  font-size: 16px;
  line-height: 1.6;
  overflow-wrap: break-word;
}
.p2pmd-note :where(*) {
  color: inherit;
}
/* Not inside math: KaTeX sets its own fonts and spacing. */
.p2pmd-note :where(*:not(.katex, .katex *)) {
  margin: revert;
  padding: revert;
  box-sizing: revert;
  font-family: inherit;
}
.p2pmd-note :is(pre, code) {
  background: none;
  color: inherit;
  font-weight: normal;
  padding: 0.15rem 0.35rem;
  border-radius: 0;
  font-family: Menlo, Monaco, Consolas, 'Courier New', monospace;
}
.p2pmd-note pre code {
  display: block;
  padding: 1rem;
}
/* Code wraps rather than run past the edge: on paper nothing scrolls, and a
   long line printed the whole note smaller. */
.p2pmd-note pre,
.p2pmd-note pre code {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.p2pmd-note blockquote {
  border-left: 3px solid #d1d5db;
  padding-left: 1rem;
  color: #374151;
}
/* A picture is never wider than the note. */
.p2pmd-note img {
  max-width: 100%;
  height: auto;
}
/* Nothing styled tables, so a table printed as loose words with nothing
   between its rows and columns. */
.p2pmd-note table {
  border-collapse: collapse;
  margin: 1rem 0;
  max-width: 100%;
}
/* Words stay whole. Breaking anywhere let a timesheet's Date and Time
   columns shrink to a letter a line ("Da/te", "8:/00/A/M") so its Task
   column could take the page. Each column keeps room for a short time or
   date, and a long column wraps between its words. */
.p2pmd-note th,
.p2pmd-note td {
  border: 1px solid #c9ccd1;
  min-width: 7ch;
  overflow-wrap: break-word;
  padding: 0.4rem 0.65rem;
  text-align: left;
  vertical-align: top;
}
/* A link or code can be one long word. Only that breaks anywhere, so the
   table still fits the page. */
.p2pmd-note th a,
.p2pmd-note th code,
.p2pmd-note td a,
.p2pmd-note td code {
  overflow-wrap: anywhere;
}
/* On a screen a table too wide for it scrolls sideways; on paper it keeps
   to the page (fitNoteTables). */
@media screen {
  .p2pmd-note:not(.p2pmd-note--paper) table {
    display: block;
    overflow-x: auto;
  }
}
.p2pmd-note th {
  background: #f2f3f5;
  font-weight: 700;
}
.p2pmd-note thead {
  display: table-header-group;
}
.p2pmd-note tr {
  break-inside: avoid;
}
.p2pmd-note p.katex-block {
  text-align: center;
  margin: 1.2em 0;
  max-width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
}
.p2pmd-note p.katex-block .katex-display {
  margin: 0;
}
/* A table too wide for the page even at half its size: its columns share
   the page, and long words break, as on the phone (fitNoteTables). */
.p2pmd-note table.p2pmd-table-wrap {
  table-layout: fixed;
  width: 100%;
}
.p2pmd-note table.p2pmd-table-wrap :is(th, td) {
  min-width: 0;
  overflow-wrap: anywhere;
}
.p2pmd-note .katex-error {
  color: #c0392b;
  font-family: monospace;
}
`;

// A note's PDF: Letter, with .4in margins, and the page's own 2rem padding
// inside them (publishCSS).
export const NOTE_PAGE_CSS = "@page { size: Letter; margin: 0.4in; }";
export const NOTE_PRINT_WIDTH = 816 - 2 * 38.4 - 2 * 32;
// A table is made at most this much smaller to fit the page. Past that its
// columns share the page instead.
export const MIN_TABLE_ZOOM = 0.5;

// How much smaller a table `natural` px wide is made to fit `width`: 1 when
// it fits, 0 when it would be less than MIN_TABLE_ZOOM of its size. At half
// size it still went past the page, and Chromium printed the whole note
// smaller.
export function tableZoom(natural, width) {
  if (!(natural > width + 0.5)) return 1;
  const zoom = width / natural;
  return zoom < MIN_TABLE_ZOOM ? 0 : zoom;
}

// A table wider than the page is made smaller to fit it, in the HTML a PDF
// is printed from. Chromium printed the whole note smaller instead, all its
// text with it. html is the note's rendered body; this lays it out out of
// sight at the page's width and gives each wide table its zoom.
export function fitNoteTables(html) {
  const box = document.createElement("div");
  box.className = "p2pmd-note p2pmd-note--paper";
  box.style.cssText = `position:fixed;left:-20000px;top:0;width:${NOTE_PRINT_WIDTH}px;visibility:hidden;pointer-events:none;`;
  box.innerHTML = html;
  document.body.appendChild(box);
  try {
    for (const table of box.querySelectorAll("table")) {
      const zoom = tableZoom(table.getBoundingClientRect().width, NOTE_PRINT_WIDTH);
      if (zoom === 0) table.classList.add("p2pmd-table-wrap");
      else if (zoom < 1) table.style.zoom = zoom.toFixed(3);
    }
    return box.innerHTML;
  } finally {
    box.remove();
  }
}

