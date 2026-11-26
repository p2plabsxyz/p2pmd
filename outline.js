// The outline beside a note (#33): its headings, #, ## and ###, in order and
// nested by level, and which one is being read. Text only, so it can be
// tested without a page; layout.js draws it.

export const OUTLINE_LEVELS = 3;
const MAX_HEADING_CHARS = 200;
const MAX_HEADINGS = 2000;

// A heading's words as the preview shows them, without the Markdown around
// them: links and pictures keep their words, code and math their insides.
export function plainHeading(text) {
  return String(text || "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/`+([^`]*)`+/g, "$1")
    .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])[*_](\S(?:.*?\S)?)[*_](?![\w*])/g, "$1$2")
    .replace(/\$+([^$]*)\$+/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+\-.!|$])/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_HEADING_CHARS);
}

// Every ATX heading up to `maxLevel`, as { level, text, line, offset }: its
// line (from 0) and where that line starts in the text. Not in a code block,
// an indented code line or an HTML comment, which the preview does not show
// as headings either. A "#" with no space after it is a tag, not a heading.
export function headingsOf(markdown, maxLevel = OUTLINE_LEVELS) {
  const out = [];
  const text = String(markdown ?? "");
  let fence = null;
  let inComment = false;
  let offset = 0;
  const lines = text.split("\n");
  for (let line = 0; line < lines.length; line++) {
    const value = lines[line];
    const start = offset;
    offset += value.length + 1;
    if (inComment) {
      if (value.includes("-->")) inComment = false;
      continue;
    }
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(value);
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
      continue;
    }
    if (mark) {
      // A backtick fence's info string cannot hold a backtick.
      if (mark[1][0] !== "`" || !mark[2].includes("`")) {
        fence = mark[1];
        continue;
      }
    }
    const opened = value.lastIndexOf("<!--");
    if (opened !== -1 && !value.includes("-->", opened + 4)) {
      inComment = true;
      if (/^\s*<!--/.test(value)) continue;
    }
    const atx = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(value);
    if (!atx) continue;
    const level = atx[1].length;
    if (level > maxLevel) continue;
    const words = plainHeading(atx[2] || "");
    if (!words) continue;
    out.push({ level, text: words, line, offset: start });
    if (out.length >= MAX_HEADINGS) break;
  }
  return out;
}

// The headings as a tree: each one under the nearest one above it of a
// higher level. A note that starts at ## has those at the top.
export function outlineTree(headings) {
  const roots = [];
  const stack = [];
  headings.forEach((heading, index) => {
    const node = { ...heading, index, children: [] };
    while (stack.length && stack[stack.length - 1].level >= heading.level) stack.pop();
    (stack.length ? stack[stack.length - 1].children : roots).push(node);
    stack.push(node);
  });
  return roots;
}

// The heading being read: the last one at or above `line`, or -1 above the
// first.
export function currentHeading(headings, line) {
  let found = -1;
  let low = 0;
  let high = headings.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (headings[mid].line <= line) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return found;
}

// What the outline shows, to tell whether it has to be drawn again: lines
// move with every edit above them, the outline only when its headings do.
export function outlineShape(headings) {
  return headings.map((h) => `${h.level} ${h.text}`).join("\n");
}

// The preview's heading for an outline one, found by its words and which of
// the headings with those words it is: the preview of a paper or of slides
// has no line numbers to go by. `shown` is the preview's heading words in
// order.
export function matchShown(headings, index, shown) {
  const target = headings[index];
  if (!target) return -1;
  let nth = 0;
  for (let i = 0; i < index; i++) if (headings[i].text === target.text) nth++;
  for (let i = 0; i < shown.length; i++) {
    if (plainHeading(shown[i]) !== target.text) continue;
    if (nth === 0) return i;
    nth--;
  }
  return -1;
}

// Which side the heading being read is taken from: the one the person
// scrolled last. In Split the preview follows the editor, but scrolling the
// preview by hand leaves the editor where it was, so the outline stayed on
// the editor's heading. Only the shown side counts in Edit and Preview.
export function paneToFollow(view, scrolled) {
  if (view === "edit") return "editor";
  if (view === "preview") return "preview";
  return scrolled === "preview" ? "preview" : "editor";
}
