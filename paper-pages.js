// A research paper's pages (IEEE). They are laid out here once, and the
// preview shows them and Export PDF prints them, so the preview is what the
// PDF has: the same A4 pages, margins, two columns, type, tables and page
// breaks. The preview used to cut pages its own way, with its own styles, and
// a wide table ran over the next column while the PDF had it fit.
//
// The pages break as Chromium prints two columns: a paragraph between its
// lines, two at least on each side; a list between its items, a table between
// its rows, code between its lines; a figure, table, code block, quote or
// equation moved on whole when it fits in the next column. PeerSky on a phone
// lays its pages out by the same rules (backend/p2pmd/ieee-browser-entry.js
// there), so a paper has the same pages on both.

// The page, A4 at 96 px to the inch, and the box its text goes in: .625in
// at each side, .75in at the top and 1in at the foot.
export const PAGE_WIDTH = 794;
export const PAGE_HEIGHT = 1123;
export const TEXT_LEFT = 60;
export const TEXT_TOP = 72;
export const TEXT_WIDTH = 674;
export const TEXT_HEIGHT = 955;
export const COLUMN_GAP = 24;
// A page with something wider than its text box is laid out as wide as it
// reaches, up to half as wide again, and shown that much smaller, so nothing
// is cut off at the edge.
export const MAX_WIDEN = 1.5;
// At least two lines of a paragraph go on each side of a break.
export const ORPHANS = 2;
export const WIDOWS = 2;
// Past this many pages the note shows as plain text.
export const MAX_PAGES = 2000;
// A table is made at most this much smaller to fit its column.
export const MIN_TABLE_ZOOM = 0.5;

// Browsers lay out in 64ths of a px.
export function toLayoutUnit(px) {
  return Math.floor(px * 64) / 64;
}

// The width of each of a text box's two columns.
export function columnWidth(width) {
  return toLayoutUnit((width - COLUMN_GAP) / 2);
}

// The text box a paper is laid out in when something in it reaches `reach`
// px across: as wide as that (a whole px, from about a third of a px over),
// as much taller, and shown smaller by as much.
export function printedPage(reach) {
  const widest = Math.min(Number(reach) || TEXT_WIDTH, TEXT_WIDTH * MAX_WIDEN);
  if (!(widest > TEXT_WIDTH + 1 / 64)) return { width: TEXT_WIDTH, height: TEXT_HEIGHT, scale: 1 };
  return {
    width: Math.floor(widest + 0.7),
    height: Math.round(TEXT_HEIGHT * widest / TEXT_WIDTH),
    scale: TEXT_WIDTH / widest
  };
}

// How many of a paragraph's lines stay in a column: as many as fit, two at
// least, and two left for the next column when that still leaves two behind;
// when it cannot, the two stay and one goes on alone. 0 moves the paragraph
// on whole. first: nothing is above it in its column, so something stays.
export function linesToKeep({ fits, lines, first }) {
  let count = fits;
  if (lines - count < WIDOWS && lines - WIDOWS >= ORPHANS) count = lines - WIDOWS;
  if (count < ORPHANS) count = first ? fits : 0;
  return Math.max(0, count);
}

// The pages' own styles, the only ones on them besides KaTeX's: the preview
// puts them in a shadow root, apart from the editor's styles, and Export PDF
// prints them on their own. Sizes are a paper's: Times at 10pt, 7pt tables
// and code, 8pt captions.
export const PAPER_PAGES_CSS = `
.ieee-page-stack {
  all: initial;
  display: block;
}
.ieee-page-stack .ieee-preview-page {
  position: relative;
  box-sizing: border-box;
  width: 210mm;
  height: 297mm;
  overflow: hidden;
  contain: strict;
  background: #ffffff;
  color: #111111;
}
.ieee-page-stack .ieee-preview-page-inner {
  position: absolute;
  left: ${TEXT_LEFT}px;
  top: ${TEXT_TOP}px;
  box-sizing: border-box;
  width: var(--ieee-text-width, ${TEXT_WIDTH}px);
  height: var(--ieee-text-height, ${TEXT_HEIGHT}px);
  transform: scale(var(--ieee-text-scale, 1));
  transform-origin: 0 0;
  color: #111111;
  font: normal 400 10pt/1.15 "Times New Roman", Times, serif;
  text-align: left;
}
.ieee-page-stack .ieee-frontmatter { margin: 0 0 0.08in; text-align: center; }
.ieee-page-stack .ieee-title { margin: 0 0 0.06in; line-height: 1.15; text-align: center; }
.ieee-page-stack .ieee-authors { max-width: 6.9in; margin: 0 auto; }
.ieee-page-stack .ieee-authors-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(0, 1fr)); gap: 0.06in 0.16in; align-items: start; justify-content: center; }
.ieee-page-stack .ieee-authors-grid--1 { grid-template-columns: minmax(0, 1fr); max-width: 3in; margin: 0 auto; }
.ieee-page-stack .ieee-authors-grid--2 { grid-template-columns: repeat(2, minmax(0, 1fr)); max-width: 5in; margin: 0 auto; }
.ieee-page-stack .ieee-authors-grid--3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.ieee-page-stack .ieee-authors-grid--4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.ieee-page-stack .ieee-author-col { min-width: 0; }
.ieee-page-stack .ieee-author-col p { margin: 0 0 0.04in; line-height: 1.2; text-align: center; }
.ieee-page-stack .ieee-preview-columns { display: block; }
.ieee-page-stack .ieee-preview-page--first .ieee-preview-columns { border-top: 1px solid #000000; padding-top: 0.08in; }
.ieee-page-stack .ieee-paper-span { margin: 0 0 0.08in; line-height: 1.15; text-align: center; }
.ieee-page-stack .ieee-paper-row { display: flex; gap: ${COLUMN_GAP}px; }
.ieee-page-stack .ieee-preview-column { flex: none; min-width: 0; overflow: hidden; }
.ieee-page-stack.ieee-page-stack--done .ieee-preview-column { overflow: visible; }
.ieee-page-stack :is(h1, h2, h3, h4, h5, h6) { display: block; font-weight: 700; line-height: 1.15; }
.ieee-page-stack h1 { margin: 0.67em 0; font-size: 2em; }
.ieee-page-stack h2 { margin: 0.83em 0; font-size: 1.5em; }
.ieee-page-stack h3 { margin: 1em 0; font-size: 1.17em; }
.ieee-page-stack h4 { margin: 1.33em 0; font-size: 1em; }
.ieee-page-stack h5 { margin: 1.67em 0; font-size: 0.83em; }
.ieee-page-stack h6 { margin: 2.33em 0; font-size: 0.67em; }
.ieee-page-stack .ieee-preview-column > :is(h2, h3, h4, h5, h6) { margin: 0.14in 0 0.04in; text-align: center; }
.ieee-page-stack .ieee-preview-column > div > h2:first-child { margin: 0.14in 0 0.04in; font-size: 1.17em; text-align: center; }
.ieee-page-stack .ieee-abstract-block { margin-bottom: 0.06in; }
.ieee-page-stack .ieee-abstract-heading { margin-bottom: 0.03in; text-align: center; }
.ieee-page-stack .ieee-preview-column p { margin: 0 0 0.06in; text-align: justify; }
.ieee-page-stack .ieee-preview-column p.ieee-paper-split { text-align-last: justify; }
.ieee-page-stack a { color: #111111; text-decoration: none; }
.ieee-page-stack .ieee-preview-column :is(ul, ol) { margin: 0 0 0.06in 0.18in; padding-left: 0.1in; }
.ieee-page-stack table { width: 100%; max-width: 100%; margin: 0 0 0.12in; border-collapse: collapse; font-size: 7pt; overflow: hidden; }
.ieee-page-stack thead { display: table-header-group; }
.ieee-page-stack :is(th, td) { min-width: 0; padding: 2px 4px; border: 1px solid #9ca3af; text-align: left; vertical-align: top; overflow-wrap: break-word; }
.ieee-page-stack :is(th, td) :is(a, code) { overflow-wrap: anywhere; }
.ieee-page-stack table.ieee-table-wrap { table-layout: fixed; width: 100%; }
.ieee-page-stack table.ieee-table-wrap :is(th, td) { overflow-wrap: anywhere; }
.ieee-page-stack th { background: #f5f5f5; font-weight: 700; }
.ieee-page-stack :is(figure, p:has(> img:only-child)) { margin: 0 0 0.12in; text-align: center; }
.ieee-page-stack :is(figcaption, .ieee-figure-caption) { margin: 0.04in 0 0.08in; font-size: 8pt; text-align: center; }
.ieee-page-stack img { display: block; max-width: 90%; height: auto; margin: 0.08in auto; }
.ieee-page-stack :is(pre, code) { padding: 2.4px 5.6px; border-radius: 0; background: none; color: inherit; font-family: Menlo, Monaco, Consolas, "Courier New", monospace; font-size: 7pt; font-weight: normal; }
.ieee-page-stack pre { white-space: pre-wrap; overflow-wrap: break-word; overflow: hidden; }
.ieee-page-stack pre code { display: block; padding: 16px; overflow: auto; white-space: inherit; }
.ieee-page-stack blockquote { padding-left: 16px; border-left: 3px solid #d1d5db; color: #374151; }
.ieee-page-stack .ieee-preview-column .ieee-reference-list { margin-left: 0; padding-left: 0; list-style: none; }
.ieee-page-stack .ieee-reference-list li { margin-bottom: 0.04in; padding-left: 0.25in; text-indent: -0.25in; }
.ieee-page-stack p.katex-block { max-width: 100%; margin: 0.06in 0; overflow: hidden; text-align: center; }
.ieee-page-stack p.katex-block .katex-display { margin: 0; }
.ieee-page-stack p.katex-block .katex { font-size: 0.7em; }
/* Math's height comes from its own struts, not from its fonts' line
   heights: Chromium prints those fonts' lines a little taller than it shows
   them, so a printed column of math ran a few px lower than the preview. */
.ieee-page-stack .katex .katex-html { line-height: 0; }
.ieee-page-stack .ieee-page-footer { position: absolute; left: 0; right: 0; top: 817.3pt; box-sizing: border-box; display: grid; grid-template-columns: 1fr auto 1fr; align-items: baseline; padding: 0 6mm; color: #111111; font-family: "Times New Roman", Times, serif; line-height: 1; }
.ieee-page-stack .ieee-page-number { font-size: 10pt; text-align: center; }
.ieee-page-stack .ieee-made-by { justify-self: end; font-size: 8pt; white-space: nowrap; }
@media screen {
  .ieee-page-stack { display: flex; flex-direction: column; align-items: center; width: 100%; }
  .ieee-page-stack .ieee-preview-page { flex: none; border: 1px solid #e5e7eb; box-shadow: 0 16px 32px rgba(15, 23, 42, 0.08); transform: scale(var(--ieee-fit-scale, 1)); transform-origin: top center; }
}
@media print {
  .ieee-page-stack .ieee-preview-page { height: 296.5mm; break-after: page; }
  .ieee-page-stack .ieee-preview-page:last-child { break-after: auto; }
}
`;

// The page around the pages for Export PDF: nothing but the pages, a page to
// a sheet of A4.
export const PAPER_PRINT_PAGE_CSS = `
@page { size: A4; margin: 0; }
html, body { margin: 0; padding: 0; background: #ffffff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`;

// Math and code read wrong in halves, so a break never goes inside them.
const WHOLE_INLINE = ".katex, .katex-display, code, kbd, samp";
// A picture moves with the caption written under it.
const PICTURES = "img, picture, video, iframe, object, embed";
// Moved to the next column whole when it fits there, at any depth, or only
// as one of the paper's own blocks.
const KEEP_WHOLE = "figure, table, pre, blockquote, p.katex-block, .ieee-abstract-block";
const KEEP_WHOLE_TOP = "ul, ol";
// Whether a part holds blocks of its own (a list item with a second
// paragraph, say) or only text, read from its tags.
const BLOCKS = "p, div, section, ul, ol, li, table, pre, blockquote, figure, h1, h2, h3, h4, h5, h6, hr";
const EDGE = 1 / 64;
const SLICE_MS = 10;
const PICTURE_WAIT_MS = 15000;

function isHeading(node) {
  return node?.nodeType === Node.ELEMENT_NODE && /^H[1-6]$/.test(node.tagName);
}

function isContent(node) {
  if (node.nodeType === Node.ELEMENT_NODE) return true;
  return node.nodeType === Node.TEXT_NODE && node.textContent.trim().length > 0;
}

// Gives the event loop back between slices so typing stays quick. Not rAF:
// frame callbacks stop in a hidden window.
function yieldToEventLoop() {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}

function pageFooter(number) {
  const footer = document.createElement("div");
  footer.className = "ieee-page-footer";
  footer.appendChild(document.createElement("div"));
  const pageNumber = document.createElement("div");
  pageNumber.className = "ieee-page-number";
  pageNumber.textContent = String(number);
  footer.appendChild(pageNumber);
  const madeBy = document.createElement("div");
  madeBy.className = "ieee-made-by";
  madeBy.appendChild(document.createTextNode("Made by "));
  const link = document.createElement("a");
  link.href = "https://github.com/p2plabsxyz/p2pmd";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "p2pmd";
  madeBy.appendChild(link);
  footer.appendChild(madeBy);
  return footer;
}

// A page: the title on the first, then two columns, each a box of its own.
// span is a heading that opens the paper's columns, across both.
function addPage(state, frontmatter, span = null) {
  const page = document.createElement("section");
  page.className = "ieee-preview-page";
  if (state.stack.childElementCount === 0) page.classList.add("ieee-preview-page--first");
  const inner = document.createElement("div");
  inner.className = "ieee-preview-page-inner";
  page.appendChild(inner);
  if (frontmatter) inner.appendChild(frontmatter);
  const columns = document.createElement("section");
  columns.className = "ieee-columns ieee-preview-columns";
  inner.appendChild(columns);
  if (span) {
    span.classList.add("ieee-paper-span");
    columns.appendChild(span);
  }
  const row = document.createElement("div");
  row.className = "ieee-paper-row";
  columns.appendChild(row);
  const boxes = [0, 1].map(() => {
    const box = document.createElement("div");
    box.className = "ieee-preview-column";
    row.appendChild(box);
    return box;
  });
  page.appendChild(pageFooter(state.stack.childElementCount + 1));
  state.stack.appendChild(page);
  // The columns take what is left of the text box under the title.
  const top = boxes[0].getBoundingClientRect().top - inner.getBoundingClientRect().top;
  const height = Math.max(0, state.height - top);
  const width = columnWidth(state.width);
  for (const box of boxes) {
    box.style.width = `${width}px`;
    box.style.height = `${height}px`;
  }
  state.page = { page, boxes };
  state.box = 0;
}

function bottomOf(node) {
  if (node.nodeType === Node.ELEMENT_NODE) return node.getBoundingClientRect().bottom;
  const range = document.createRange();
  range.selectNodeContents(node);
  return range.getBoundingClientRect().bottom;
}

function isBlockLevel(element) {
  const display = window.getComputedStyle(element).display;
  return !display.startsWith("inline") && display !== "contents" && display !== "none";
}

function holdsBlocks(node) {
  return Array.from(node.children).some((child) => child.matches(BLOCKS));
}

// A margin at the top of a column after a break is dropped, with every
// margin that runs into it, as a printed page drops it.
function dropTopMargins(node) {
  let element = node?.nodeType === Node.ELEMENT_NODE ? node : null;
  while (element) {
    element.style.marginTop = "0px";
    const style = window.getComputedStyle(element);
    if (parseFloat(style.borderTopWidth) > 0 || parseFloat(style.paddingTop) > 0) return;
    let next = null;
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.data.trim()) break;
        continue;
      }
      if (child.nodeType === Node.ELEMENT_NODE) {
        if (isBlockLevel(child)) next = child;
        break;
      }
    }
    element = next;
  }
}

function keepsWhole(node, topLevel) {
  if (node.nodeType !== Node.ELEMENT_NODE) return true;
  return node.matches(KEEP_WHOLE) || (topLevel && node.matches(KEEP_WHOLE_TOP));
}

// The part between two places, with its links, bold, math and the rest as
// they were. from and to are { container, offset }, or null for its start
// and end.
function partBetween(node, from, to) {
  const range = document.createRange();
  if (from) range.setStart(from.container, from.offset);
  else range.setStart(node, 0);
  if (to) range.setEnd(to.container, to.offset);
  else range.setEnd(node, node.childNodes.length);
  const part = node.cloneNode(false);
  part.appendChild(range.cloneContents());
  return part;
}

// Whether a place in a paragraph is inside math or code. A place at the very
// start of an inline element counts as before it.
function placeBefore(root, container, offset) {
  while (container !== root) {
    let leading = container.nodeType === Node.TEXT_NODE ? !container.data.slice(0, offset).trim() : true;
    for (let index = 0; leading && index < offset && index < container.childNodes.length; index++) {
      const child = container.childNodes[index];
      if (child.nodeType === Node.TEXT_NODE ? child.data.trim() : !child.matches?.(".katex-mathml")) leading = false;
    }
    if (!leading) break;
    offset = Array.prototype.indexOf.call(container.parentNode.childNodes, container);
    container = container.parentNode;
  }
  const element = container.nodeType === Node.ELEMENT_NODE ? container : container.parentElement;
  const whole = element?.closest(WHOLE_INLINE);
  return { container, offset, allowed: !whole || !root.contains(whole) || whole === root };
}

// Where each line of a laid out paragraph starts, from its second line on:
// the first letter that is further down and back at the start of the line.
function lineStarts(paragraph) {
  const style = window.getComputedStyle(paragraph);
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2 || 16;
  const rtl = style.direction === "rtl";
  const starts = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
  let previous = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest(".katex-mathml")) continue;
    const text = node.data;
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      const width = code >= 0xd800 && code <= 0xdbff && index + 1 < text.length ? 2 : 1;
      if (/\s|[​-‍﻿]/.test(text[index])) continue;
      range.setStart(node, index);
      range.setEnd(node, index + width);
      const rect = range.getClientRects()[0];
      if (width === 2) index += 1;
      if (!rect) continue;
      if (previous && rect.top > previous.top + lineHeight * 0.3 &&
        (rtl ? rect.left > previous.left + 0.5 : rect.left < previous.left - 0.5)) {
        starts.push(placeBefore(paragraph, node, width === 2 ? index - 1 : index));
      }
      previous = rect;
    }
  }
  return starts;
}

// A paragraph split between its lines: as many as fit, keeping two on each
// side of the break, and never a break inside math or code.
function splitAtLines(parent, node, limit, first) {
  parent.appendChild(node);
  const starts = lineStarts(node);
  parent.removeChild(node);
  if (!starts.length) return null;
  const lines = starts.length + 1;
  const before = (count) => partBetween(node, null, starts[count - 1]);
  let low = 1;
  let high = starts.length;
  let best = 0;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const probe = before(middle);
    parent.appendChild(probe);
    const fits = bottomOf(probe) <= limit + EDGE;
    probe.remove();
    if (fits) {
      best = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  let count = linesToKeep({ fits: best, lines, first });
  while (count > 0 && !starts[count - 1].allowed) count -= 1;
  if (count < 1) return null;
  const fit = before(count);
  // The last line before the break stays justified.
  if (fit.tagName === "P") fit.classList.add("ieee-paper-split");
  return { fit, rest: partBetween(node, starts[count - 1], null) };
}

// A list split inside an item goes on with that item, unmarked, and counts on.
function continueList(list, fit, rest, continued) {
  if (continued && rest.firstElementChild) rest.firstElementChild.style.listStyleType = "none";
  if (list.tagName !== "OL") return;
  const start = parseInt(list.getAttribute("start") || "1", 10) || 1;
  const done = fit.querySelectorAll(":scope > li").length - (continued ? 1 : 0);
  rest.setAttribute("start", String(start + done));
}

// A list, the abstract or another block of blocks, split between its parts.
function splitChildren(parent, node, limit, first) {
  const fit = node.cloneNode(false);
  parent.appendChild(fit);
  const children = Array.from(node.childNodes).filter(isContent);
  let rest = null;
  let continued = false;
  for (let index = 0; index < children.length; index++) {
    const child = children[index].cloneNode(true);
    fit.appendChild(child);
    if (bottomOf(child) <= limit + EDGE) continue;
    fit.removeChild(child);
    const part = splitPart(fit, child, limit, first && index === 0, false);
    rest = node.cloneNode(false);
    if (part) {
      fit.appendChild(part.fit);
      rest.appendChild(part.rest);
      continued = true;
    } else if (index === 0) {
      fit.remove();
      return null;
    } else {
      rest.appendChild(child);
    }
    children.slice(index + 1).forEach((next) => rest.appendChild(next.cloneNode(true)));
    break;
  }
  fit.remove();
  if (!rest) return null;
  if (node.tagName === "OL" || node.tagName === "UL") continueList(node, fit, rest, continued);
  return { fit, rest };
}

// A table still wider than its column once the page is as wide as it gets
// is made smaller to fit, its columns kept as they were. One that would be
// less than half its size instead takes the column's width, its cells
// wrapping anywhere. It ran over the next column's text before.
function fitTable(table, box) {
  if (table.dataset.ieeeFit) return;
  table.dataset.ieeeFit = "1";
  const width = box.clientWidth;
  const natural = table.getBoundingClientRect().width;
  if (!(natural > width + 1)) return;
  const zoom = width / natural;
  if (zoom < MIN_TABLE_ZOOM) {
    table.dataset.ieeeColumns = "wrap";
    table.classList.add("ieee-table-wrap");
    return;
  }
  // Measured at its own size first: a size read on a table made smaller is
  // in other px in each browser.
  fixTableColumns(table);
  table.style.zoom = zoom.toFixed(4);
}

// A table's columns keep the widths they have in its column, so a table
// split over two columns or pages has the same columns in both parts.
function fixTableColumns(table) {
  if (table.dataset.ieeeColumns) return;
  table.dataset.ieeeColumns = "fixed";
  const first = table.rows[0];
  if (!first) return;
  if (Array.from(table.rows).some((row) => Array.from(row.cells).some((cell) => cell.colSpan > 1 || cell.rowSpan > 1))) return;
  const widths = () => Array.from(first.cells, (cell) => cell.getBoundingClientRect().width);
  const target = widths();
  const group = document.createElement("colgroup");
  for (const width of target) {
    const col = document.createElement("col");
    col.style.width = `${width}px`;
    group.appendChild(col);
  }
  table.insertBefore(group, table.firstChild);
  table.style.tableLayout = "fixed";
  // A column's width holds its padding and borders other than a cell's box
  // does: what each came out at is put right once.
  widths().forEach((width, index) => {
    group.children[index].style.width = `${2 * target[index] - width}px`;
  });
}

// A table split between rows, its heading again at the top of the next part.
function splitTable(parent, table, limit) {
  const head = table.tHead;
  const rows = Array.from(table.tBodies).flatMap((body) => Array.from(body.rows));
  if (rows.length < 2) return null;
  const columns = table.querySelector(":scope > colgroup");
  const shell = () => {
    const copy = table.cloneNode(false);
    if (columns) copy.appendChild(columns.cloneNode(true));
    if (head) copy.appendChild(head.cloneNode(true));
    const body = document.createElement("tbody");
    copy.appendChild(body);
    return { copy, body };
  };
  const fit = shell();
  parent.appendChild(fit.copy);
  let count = 0;
  for (const row of rows) {
    const copy = row.cloneNode(true);
    fit.body.appendChild(copy);
    if (fit.copy.getBoundingClientRect().bottom > limit + EDGE) {
      copy.remove();
      break;
    }
    count += 1;
  }
  fit.copy.remove();
  if (count === 0 || count === rows.length) return null;
  const rest = shell();
  rows.slice(count).forEach((row) => rest.body.appendChild(row.cloneNode(true)));
  return { fit: fit.copy, rest: rest.copy };
}

// Code too long for a column, split between its lines.
function splitCode(parent, pre, limit) {
  const code = pre.querySelector(":scope > code");
  const holder = code || pre;
  if (holder.children.length) return null;
  const lines = holder.textContent.split("\n");
  if (lines.length < 2) return null;
  const part = (from, to) => {
    const copy = pre.cloneNode(true);
    (code ? copy.querySelector(":scope > code") : copy).textContent = lines.slice(from, to).join("\n");
    return copy;
  };
  let count = 0;
  for (let index = 1; index < lines.length; index++) {
    const probe = part(0, index);
    parent.appendChild(probe);
    const fits = bottomOf(probe) <= limit + EDGE;
    probe.remove();
    if (!fits) break;
    count = index;
  }
  if (count < 1) return null;
  return { fit: part(0, count), rest: part(count, lines.length) };
}

// Splits a part that does not fit above limit, or null when it moves on
// whole. first: nothing is above it in its column.
function splitPart(parent, node, limit, first, topLevel) {
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  if (keepsWhole(node, topLevel) && !first) return null;
  if (node.matches("p.katex-block, figure, img, hr")) return null;
  if (node.tagName === "TABLE") return splitTable(parent, node, limit);
  if (node.tagName === "PRE") return splitCode(parent, node, limit);
  if (node.tagName === "P" || isHeading(node) || !holdsBlocks(node)) {
    // A picture stays on the page of the caption under it.
    if (node.querySelector(PICTURES)) return null;
    return splitAtLines(parent, node, limit, first);
  }
  return splitChildren(parent, node, limit, first);
}

function waitForPicture(image) {
  if (image.complete) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, PICTURE_WAIT_MS);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    image.addEventListener("load", done, { once: true });
    image.addEventListener("error", done, { once: true });
  });
}

// Pictures are in before anything is measured, and each keeps its size
// wherever it is copied to, the PDF's page included.
async function waitForPictures(box, layout) {
  const copies = Array.from(box.querySelectorAll("img"));
  await Promise.all(copies.map(waitForPicture));
  const originals = Array.from(layout.querySelectorAll(".ieee-columns img"));
  copies.forEach((copy, index) => {
    const image = originals[index];
    if (!image || !(copy.naturalWidth > 0 && copy.naturalHeight > 0)) return;
    image.setAttribute("width", String(copy.naturalWidth));
    image.setAttribute("height", String(copy.naturalHeight));
  });
}

// How far right anything in the paper reaches in one of its columns, the
// text box's own width when nothing is wider. A part wider than its column,
// a long link say, counts as if in the second column, so it does not turn on
// which column it lands in. Math keeps a hidden copy of itself for screen
// readers in a box of one px, which reaches nowhere.
function reachOf(box) {
  const column = columnWidth(TEXT_WIDTH);
  let reach = TEXT_WIDTH;
  if (box.scrollWidth <= box.clientWidth) return reach;
  const left = box.getBoundingClientRect().left;
  const range = document.createRange();
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => node.nodeType === Node.ELEMENT_NODE && node.matches(".katex-mathml")
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let rect;
    if (node.nodeType === Node.TEXT_NODE) {
      range.selectNodeContents(node);
      rect = range.getBoundingClientRect();
    } else {
      rect = node.getBoundingClientRect();
    }
    const right = rect.right - left;
    if ((rect.width > 0 || rect.height > 0) && right > column) {
      reach = Math.max(reach, column + COLUMN_GAP + right);
    }
  }
  return reach;
}

// Lays the paper's blocks out on pages in stack, a text box of width by
// height. False when a newer layout took over or there are too many pages.
async function fillPages(layout, stack, width, height, isCurrent) {
  const frontmatter = layout.querySelector(":scope > .ieee-frontmatter");
  const source = layout.querySelector(":scope > .ieee-columns");
  if (!source) return false;
  const state = { stack, width, height, page: null, box: 0 };
  const queue = Array.from(source.childNodes).filter(isContent).map((node) => node.cloneNode(true));
  addPage(state, frontmatter?.cloneNode(true) || null, isHeading(queue[0]) ? queue.shift() : null);
  let atStart = true;
  let sliceStartedAt = performance.now();

  const nextBox = () => {
    if (state.box === 0) {
      state.box = 1;
      return true;
    }
    if (stack.childElementCount >= MAX_PAGES) return false;
    addPage(state, null);
    return true;
  };

  while (queue.length) {
    if (performance.now() - sliceStartedAt > SLICE_MS) {
      await yieldToEventLoop();
      if (!isCurrent()) return false;
      sliceStartedAt = performance.now();
    }
    const node = queue.shift();
    const box = state.page.boxes[state.box];
    const limit = box.getBoundingClientRect().bottom;
    const first = !box.firstChild;
    box.appendChild(node);
    if (node.nodeType === Node.ELEMENT_NODE) {
      for (const table of node.tagName === "TABLE" ? [node] : node.querySelectorAll("table")) {
        fitTable(table, box);
        fixTableColumns(table);
      }
    }
    if (first && !atStart) dropTopMargins(node);
    if (bottomOf(node) <= limit + EDGE) {
      atStart = false;
      continue;
    }
    box.removeChild(node);
    const split = splitPart(box, node, limit, first, true);
    if (split) {
      box.appendChild(split.fit);
      queue.unshift(split.rest);
    } else if (first) {
      // Too tall for any column: it is cut off at the foot.
      box.appendChild(node);
    } else {
      queue.unshift(node);
    }
    atStart = false;
    if (!nextBox()) return false;
  }
  return true;
}

// Lays a paper out on pages. layout is renderDocument's paper (frontmatter
// and columns), stack an empty .ieee-page-stack inside staging, and staging
// a box in the document, out of sight, with PAPER_PAGES_CSS and nothing else
// over it, at a scale of 1. isCurrent says whether this layout is still
// wanted. True once the pages are done.
export async function layOutPaperPages(layout, stack, staging, isCurrent = () => true) {
  const source = layout.querySelector(":scope > .ieee-columns");
  if (!source) return false;
  // The whole paper in one column first: its pictures and fonts load, and it
  // shows whether anything is wider than a column.
  const inner = document.createElement("div");
  inner.className = "ieee-preview-page-inner";
  inner.style.cssText = "position:static;height:auto";
  const box = document.createElement("div");
  box.className = "ieee-preview-column";
  box.style.cssText = `width:${columnWidth(TEXT_WIDTH)}px;overflow:hidden`;
  for (const node of source.childNodes) {
    if (isContent(node)) box.appendChild(node.cloneNode(true));
  }
  inner.appendChild(box);
  stack.appendChild(inner);
  let page;
  try {
    await waitForPictures(box, layout);
    // Reading a size lays the paper out, which asks for the fonts it uses.
    box.getBoundingClientRect();
    await document.fonts?.ready;
    if (!isCurrent()) return false;
    page = printedPage(reachOf(box));
  } finally {
    inner.remove();
  }
  stack.style.setProperty("--ieee-text-width", `${page.width}px`);
  stack.style.setProperty("--ieee-text-height", `${page.height}px`);
  if (!await fillPages(layout, stack, page.width, page.height, isCurrent)) return false;
  // Made smaller only now: everything was measured at its own size.
  stack.style.setProperty("--ieee-text-scale", page.scale.toFixed(6));
  stack.classList.add("ieee-page-stack--done");
  return isCurrent();
}
