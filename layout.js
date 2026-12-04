// The note's layout: Edit, Split or Preview (view-mode.js), the bar between
// the editor and the preview in Split, and the outline of the note's
// headings beside them (outline.js, #33). All of it is this device's own:
// nothing here goes to the room, so editing together is as it was.
import { markdownInput, markdownPreview, slidesPreview, viewSlidesButton } from "./common.js";
import { editorTopLineNumber, editorOffsetTop, previewNodeForLine, previewMovedByApp, previewHeadingRoot } from "./noteEditor.js";
import { showSlideAtCaret } from "./p2p.js";
import { headingsOf, outlineTree, currentHeading, outlineShape, matchShown, paneToFollow } from "./outline.js";
import {
  VIEWS,
  readView,
  saveView,
  readSplit,
  saveSplit,
  splitAt,
  splitForKey,
  splitColumns,
  readOutlineOpen,
  saveOutlineOpen
} from "./view-mode.js";

const storage = (() => { try { return window.localStorage; } catch { return null; } })();
const panel = document.getElementById("editor-panel");
const body = document.getElementById("editor-body");
const divider = document.getElementById("split-divider");
const viewButtons = [...document.querySelectorAll("#view-modes [data-view]")];
const outlinePanel = document.getElementById("outline-panel");
const outlineList = document.getElementById("outline-list");
const outlineEmpty = document.getElementById("outline-empty");
const outlineToggle = document.getElementById("outline-toggle");
const outlineClose = document.getElementById("outline-close");
const scrim = document.getElementById("outline-scrim");

// Below this the outline is a drawer over the note, opened by its button.
const narrowQuery = window.matchMedia("(max-width: 768px)");
const DIVIDER_PX = 10;

let view = readView(storage);
let split = readSplit(storage);
let outlineOpen = readOutlineOpen(storage);
let drawerOpen = false;

// ---- Edit, Split, Preview ----

function showsEditor() {
  return view !== "preview";
}

function showsPreview() {
  return view !== "edit";
}

function applySplit() {
  const { editor, preview } = splitColumns(split);
  panel.style.setProperty("--editor-share", editor);
  panel.style.setProperty("--preview-share", preview);
  const percent = Math.round(split * 100);
  divider.setAttribute("aria-valuenow", String(percent));
  divider.setAttribute("aria-valuetext", `Editor ${percent}%, preview ${100 - percent}%`);
}

// The panes changed size: the cursor overlay, the scroll sync and a paper's
// pages go by the window's size, so tell them as a resize would.
function panesResized() {
  window.dispatchEvent(new Event("resize"));
  markdownInput.dispatchEvent(new Event("scroll"));
}

export function setView(next, { save = true } = {}) {
  if (!VIEWS.includes(next)) return;
  view = next;
  panel.dataset.view = view;
  for (const button of viewButtons) button.setAttribute("aria-pressed", String(button.dataset.view === view));
  if (save) saveView(storage, view);
  panesResized();
  scheduleCurrent();
}

for (const button of viewButtons) {
  button.addEventListener("click", () => setView(button.dataset.view));
}

// Slides show in the preview, so they bring it out of the Edit view. Slides
// already drawn there just come into sight, rather than off.
viewSlidesButton?.addEventListener("click", (event) => {
  if (view !== "edit") return;
  setView("split");
  if (window.isSlideMode) event.stopImmediatePropagation();
}, { capture: true });

// So does a deck or a paper Local AI wrote into a note that was neither.
for (const made of ["p2pmd:became-slides", "p2pmd:became-paper"]) {
  document.addEventListener(made, () => {
    if (view === "edit") setView("split");
  });
}

// ---- The bar between the editor and the preview ----

let dragging = null;

function setSplit(next, { save = false } = {}) {
  split = next;
  applySplit();
  if (save) saveSplit(storage, split);
}

divider.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  divider.setPointerCapture?.(event.pointerId);
  dragging = event.pointerId;
  document.body.classList.add("resizing-split");
});

divider.addEventListener("pointermove", (event) => {
  if (dragging !== event.pointerId) return;
  const rect = panel.getBoundingClientRect();
  setSplit(splitAt(event.clientX - DIVIDER_PX / 2, rect.left, rect.width - DIVIDER_PX));
});

function endDrag(event) {
  if (dragging === null || dragging !== event.pointerId) return;
  dragging = null;
  document.body.classList.remove("resizing-split");
  saveSplit(storage, split);
  panesResized();
}
divider.addEventListener("pointerup", endDrag);
divider.addEventListener("pointercancel", endDrag);

divider.addEventListener("dblclick", () => {
  setSplit(splitForKey(split, "Enter"), { save: true });
  panesResized();
});

divider.addEventListener("keydown", (event) => {
  const next = splitForKey(split, event.key);
  if (next === null) return;
  event.preventDefault();
  setSplit(next, { save: true });
  panesResized();
});

// ---- The outline ----

let headings = [];
let shape = null;
let links = [];
let current = -1;
// Which of the preview's headings each outline one is, while the preview is
// pages or slides (null: not worked out since the last change).
let shownMap = null;
// The side scrolled last, editor or preview: the outline follows it.
let scrolled = "editor";

function isNarrow() {
  return narrowQuery.matches;
}

function outlineShown() {
  return isNarrow() ? drawerOpen : outlineOpen;
}

function applyOutline() {
  const shown = outlineShown();
  body.classList.toggle("outline-open", shown);
  body.classList.toggle("outline-drawer", isNarrow() && drawerOpen);
  scrim.classList.toggle("hidden", !(isNarrow() && drawerOpen));
  outlineToggle.setAttribute("aria-expanded", String(shown));
  if (shown) scheduleCurrent();
}

function openOutline(open, { focus = false } = {}) {
  if (isNarrow()) {
    drawerOpen = open;
  } else {
    outlineOpen = open;
    saveOutlineOpen(storage, open);
  }
  applyOutline();
  if (!isNarrow()) panesResized();
  if (open && focus) (links[Math.max(0, current)] || outlineClose).focus({ preventScroll: true });
  if (!open && focus) outlineToggle.focus({ preventScroll: true });
}

outlineToggle.addEventListener("click", () => openOutline(!outlineShown(), { focus: isNarrow() }));
outlineClose.addEventListener("click", () => openOutline(false, { focus: true }));
scrim.addEventListener("click", () => openOutline(false, { focus: true }));
narrowQuery.addEventListener("change", () => {
  drawerOpen = false;
  applyOutline();
});

outlinePanel.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && isNarrow() && drawerOpen) {
    event.preventDefault();
    openOutline(false, { focus: true });
    return;
  }
  const at = links.indexOf(document.activeElement);
  if (at === -1) return;
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: links.length - 1 }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  links[Math.max(0, Math.min(links.length - 1, to))]?.focus();
});

function drawList(nodes) {
  const list = document.createElement("ul");
  for (const node of nodes) {
    const item = document.createElement("li");
    item.className = `outline-item outline-level-${node.level}`;
    const link = document.createElement("button");
    link.type = "button";
    link.className = "outline-link";
    link.dataset.index = String(node.index);
    // Words from the note, which anyone in the room writes: text, never markup.
    link.textContent = node.text;
    link.title = node.text;
    link.addEventListener("click", () => jumpTo(node.index));
    links[node.index] = link;
    item.append(link);
    if (node.children.length) item.append(drawList(node.children));
    list.append(item);
  }
  return list;
}

function refreshOutline() {
  headings = headingsOf(markdownInput.value || "");
  shownMap = null;
  const nextShape = outlineShape(headings);
  if (nextShape !== shape) {
    shape = nextShape;
    const hadFocus = outlinePanel.contains(document.activeElement) ? links.indexOf(document.activeElement) : -1;
    links = [];
    const tree = drawList(outlineTree(headings));
    outlineList.replaceChildren(...tree.childNodes);
    outlineEmpty.classList.toggle("hidden", headings.length > 0);
    current = -1;
    if (hadFocus !== -1) links[Math.min(hadFocus, links.length - 1)]?.focus({ preventScroll: true });
  }
  scheduleCurrent();
}

// The preview's headings in order, as the outline counts them: in the slides
// when slides show, on a paper's pages when it has them, and never one in a
// quote or a list.
function shownHeadings() {
  const root = window.isSlideMode ? slidesPreview : previewHeadingRoot();
  return [...root.querySelectorAll("h1, h2, h3")].filter((h) => !h.closest("blockquote, li"));
}

function previewHeadingFor(index) {
  const heading = headings[index];
  if (!heading) return null;
  if (!window.isSlideMode) {
    const node = previewNodeForLine(heading.line);
    if (node && /^H[1-3]$/.test(node.tagName)) return node;
  }
  const shown = shownHeadings();
  const at = matchShown(headings, index, shown.map((h) => h.textContent));
  return at === -1 ? null : shown[at];
}

function scrollPreviewTo(node) {
  if (!node) return;
  const box = markdownPreview.getBoundingClientRect();
  const top = node.getBoundingClientRect().top - box.top + markdownPreview.scrollTop - 8;
  markdownPreview.scrollTop = Math.max(0, top);
}

// To a heading, in the editor and the preview both: the editor's caret goes
// to it, without taking the focus, so typing goes on there once it is back
// in the note.
function jumpTo(index) {
  const heading = headings[index];
  if (!heading) return;
  setCurrent(index);
  if (isNarrow() && drawerOpen) openOutline(false, { focus: true });
  // After the click is over: the mouse coming up puts back the caret the
  // editor had when it lost the focus.
  setTimeout(() => {
    if (headings[index] !== heading) return;
    try { markdownInput.setSelectionRange(heading.offset, heading.offset); } catch { }
    if (showsEditor()) {
      const top = editorOffsetTop(heading.offset);
      if (top !== null) markdownInput.scrollTop = Math.max(0, top - 4);
    }
    if (!showsPreview()) return;
    if (window.isSlideMode) {
      showSlideAtCaret();
    } else {
      // After the scroll sync has had its turn with the editor's move.
      requestAnimationFrame(() => requestAnimationFrame(() => scrollPreviewTo(previewHeadingFor(index))));
    }
  }, 0);
}

function setCurrent(index) {
  if (index === current) return;
  links[current]?.removeAttribute("aria-current");
  current = index;
  const link = links[current];
  if (!link) return;
  link.setAttribute("aria-current", "location");
  // Kept in sight in a long outline, without moving the page.
  const box = outlineList.getBoundingClientRect();
  const at = link.getBoundingClientRect();
  if (at.top < box.top) outlineList.scrollTop -= box.top - at.top + 4;
  else if (at.bottom > box.bottom) outlineList.scrollTop += at.bottom - box.bottom + 4;
}

// The heading being read: by the line at the top of the editor, or when the
// preview was scrolled last (or shows alone), by the last heading that has
// scrolled up to the preview's top.
function findCurrent() {
  if (!headings.length) return -1;
  if (paneToFollow(view, scrolled) === "editor") {
    const line = editorTopLineNumber();
    if (line !== null) return currentHeading(headings, line);
  }
  if (window.isSlideMode) return -1;
  const shown = shownHeadings();
  if (!shownMap) {
    const texts = shown.map((h) => h.textContent);
    shownMap = headings.map((_, i) => matchShown(headings, i, texts));
  }
  const top = markdownPreview.getBoundingClientRect().top + 24;
  let found = -1;
  shownMap.forEach((at, i) => {
    if (at !== -1 && shown[at] && shown[at].getBoundingClientRect().top <= top) found = i;
  });
  return found;
}

let currentFrame = 0;
function scheduleCurrent() {
  if (currentFrame || !outlineShown()) return;
  currentFrame = requestAnimationFrame(() => {
    currentFrame = 0;
    setCurrent(findCurrent());
  });
}

markdownInput.addEventListener("scroll", () => {
  scrolled = "editor";
  scheduleCurrent();
}, { passive: true });
markdownPreview.addEventListener("scroll", () => {
  // Not when the preview only followed the editor or kept its place.
  if (!previewMovedByApp()) scrolled = "preview";
  scheduleCurrent();
}, { passive: true });
document.addEventListener("p2pmd:rendered", refreshOutline);
// A paper's pages come a while after the note is rendered: its headings were
// looked for before they were there, so none was ever marked as read.
document.addEventListener("p2pmd:pages", () => {
  shownMap = null;
  scheduleCurrent();
});
document.addEventListener("p2pmd:note", () => {
  if (drawerOpen) openOutline(false);
  refreshOutline();
});

// ---- Start ----

panel.dataset.view = view;
for (const button of viewButtons) button.setAttribute("aria-pressed", String(button.dataset.view === view));
applySplit();
applyOutline();
refreshOutline();
