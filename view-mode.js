// How the editor and the preview share the page, as in HackMD: Edit (the
// editor alone, the default), Split (side by side, the bar between them
// dragged to taste) or Preview (the preview alone). Kept on this device,
// for every note; nothing of it goes to the room. layout.js draws it.

export const VIEWS = ["edit", "split", "preview"];
export const DEFAULT_VIEW = "edit";
export const VIEW_LABELS = { edit: "Edit", split: "Split", preview: "Preview" };

// The editor's share of the width in Split, between these.
export const SPLIT_MIN = 0.2;
export const SPLIT_MAX = 0.8;
export const SPLIT_DEFAULT = 0.5;
// One arrow key press moves the bar this much.
export const SPLIT_STEP = 0.02;

const VIEW_KEY = "p2pmd-view";
const SPLIT_KEY = "p2pmd-split";
const OUTLINE_KEY = "p2pmd-outline-open";

function get(storage, key) {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}

function set(storage, key, value) {
  try { storage?.setItem(key, String(value)); } catch { }
}

export function cleanView(value) {
  return VIEWS.includes(value) ? value : DEFAULT_VIEW;
}

export function readView(storage) {
  return cleanView(get(storage, VIEW_KEY));
}

export function saveView(storage, view) {
  set(storage, VIEW_KEY, cleanView(view));
}

export function clampSplit(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return SPLIT_DEFAULT;
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, n));
}

export function readSplit(storage) {
  const raw = get(storage, SPLIT_KEY);
  return raw == null || raw === "" ? SPLIT_DEFAULT : clampSplit(raw);
}

export function saveSplit(storage, split) {
  set(storage, SPLIT_KEY, clampSplit(split).toFixed(3));
}

// Where the bar is with the pointer at x, over a pair of panes from `left`
// that is `width` wide.
export function splitAt(x, left, width) {
  if (!(width > 0)) return SPLIT_DEFAULT;
  return clampSplit((x - left) / width);
}

// What a key does to the bar: arrows move it, Home and End take it to the
// ends, Enter puts it back in the middle. Null for any other key.
export function splitForKey(split, key) {
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      return clampSplit(split - SPLIT_STEP);
    case "ArrowRight":
    case "ArrowUp":
      return clampSplit(split + SPLIT_STEP);
    case "Home":
      return SPLIT_MIN;
    case "End":
      return SPLIT_MAX;
    case "Enter":
      return SPLIT_DEFAULT;
    default:
      return null;
  }
}

// The columns of a split: the editor's share and the preview's, as grid
// fractions.
export function splitColumns(split) {
  const left = Math.round(clampSplit(split) * 1000);
  return { editor: `${left}fr`, preview: `${1000 - left}fr` };
}

// The outline is open unless someone closed it.
export function readOutlineOpen(storage) {
  return get(storage, OUTLINE_KEY) !== "0";
}

export function saveOutlineOpen(storage, open) {
  set(storage, OUTLINE_KEY, open ? "1" : "0");
}
