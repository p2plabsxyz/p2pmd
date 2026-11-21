// A small model can get stuck: the same few characters, or the same line,
// again and again until it runs out of words. Create with AI stops a run as
// soon as the end of its answer does that, and keeps the answer up to the
// first copy. P2PMD and PeerPad have the same file, so keep the two alike.

// The same 1 to UNIT_MAX characters, UNIT_REPEATS times in a row and
// UNIT_SPAN characters at least ("aaaaaaaaaaaa" alone is too little to say).
export const UNIT_MAX = 40;
export const UNIT_REPEATS = 12;
export const UNIT_SPAN = 24;
// One emoji or letter alone, as in a row of party emoji someone asked for,
// takes this many.
export const SINGLE_REPEATS = 30;
// The same line, or the same two or three lines, LINE_REPEATS times in a
// row. A table row twice that.
export const LINE_REPEATS = 6;
const BLOCK_MAX = 3;
// Code repeats on purpose: a board of 64 squares, a row of zeros. In code,
// and in a code block of a note, only this many copies are a loop.
export const CODE_REPEATS = 80;

// Text that says something: a letter, a digit or an emoji. Rules,
// separators, table borders and indents repeat on purpose and never count.
const MEANING = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;

// Lines that code repeats on purpose: closing tags, braces and block ends.
const CLOSER = /^\s*(?:<\/[\w:-]+>\s*)+$|^\s*[)\]}]+[;,]?\s*$|^\s*(?:end|fi|done|esac|endif|endfor|endwhile)\s*;?\s*$/i;

function isTableRow(line) {
  return /^\s*\|.*\|\s*$/.test(line);
}

// Whether the end of a note is inside a code block still open.
function inCodeBlock(text) {
  return (text.match(/^ {0,3}(```|~~~)/gm) || []).length % 2 === 1;
}

// A unit made of a shorter one ("abab" of "ab") was judged at that length.
function repeatsSmaller(unit) {
  for (let size = 1; size <= unit.length / 2; size++) {
    if (unit.length % size === 0 && unit.slice(0, size).repeat(unit.length / size) === unit) return true;
  }
  return false;
}

function graphemes(text) {
  try {
    return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].length;
  } catch {
    return [...text].length;
  }
}

// The same unit of characters at the end, as { unit, copies, start }: start
// is where the repeats begin. The shortest unit that repeats is the one
// found, so "abab..." is "ab", not "abab".
function unitLoop(text, repeats) {
  const n = text.length;
  if (n < UNIT_SPAN) return null;
  for (let size = 1; size <= UNIT_MAX && size * repeats <= n; size++) {
    // How far back the end keeps repeating every `size` characters. Enough
    // to know is enough while looking.
    const enough = size * repeats + UNIT_SPAN;
    let run = 0;
    while (run < n - size && run < enough && text.charCodeAt(n - 1 - run) === text.charCodeAt(n - 1 - run - size)) run++;
    if (Math.floor((run + size) / size) < repeats || run + size < UNIT_SPAN) continue;
    while (run < n - size && text.charCodeAt(n - 1 - run) === text.charCodeAt(n - 1 - run - size)) run++;
    let start = n - run - size;
    // Never half of a character made of two (an emoji).
    const code = text.charCodeAt(start);
    if (code >= 0xdc00 && code <= 0xdfff) start++;
    const unit = text.slice(start, start + size);
    // Whole lines over again are for the line rule, which knows the ones
    // code repeats on purpose.
    if (!MEANING.test(unit) || unit.includes("\n") || repeatsSmaller(unit)) continue;
    const copies = Math.floor((n - start) / size);
    if (copies < Math.max(repeats, graphemes(unit) === 1 ? SINGLE_REPEATS : 0)) continue;
    return { unit, copies, start, size };
  }
  return null;
}

// The same line, or block of lines, at the end, as { lines, copies, end }:
// end is the line the first copy ends at. Blank lines between them do not
// count, so two paragraphs said in turn are a block of two. The last line
// may still be coming, so only whole lines count.
function lineLoop(lines, repeats) {
  const filled = [];
  lines.slice(0, -1).forEach((line, at) => {
    if (line.trim()) filled.push({ line, at });
  });
  const same = (a, b) => a.line === b.line;
  for (let size = 1; size <= BLOCK_MAX; size++) {
    const end = filled.length;
    if (end < size * 2) break;
    const block = filled.slice(end - size);
    if (!block.some(({ line }) => MEANING.test(line) && !CLOSER.test(line))) continue;
    let copies = 1;
    let start = end - size;
    while (start - size >= 0 && filled.slice(start - size, start).every((line, i) => same(line, block[i]))) {
      copies++;
      start -= size;
    }
    const need = block.every(({ line }) => isTableRow(line)) ? repeats * 2 : repeats;
    if (copies >= need) return { lines: block.map(({ line }) => line), copies, end: filled[start + size - 1].at };
  }
  return null;
}

// A runaway loop at the end of an answer still coming, or null. `code` for
// an answer that is code (PeerPad's panes). What it gives:
//   kept     the answer up to the end of the first copy
//   unit     what repeats (a few characters, or the line or lines)
//   copies   how many times in a row
export function findLoop(text, { code = false } = {}) {
  const value = String(text ?? "");
  const looser = code || inCodeBlock(value);
  const unit = unitLoop(value, looser ? CODE_REPEATS : UNIT_REPEATS);
  if (unit) {
    return { kind: "unit", unit: unit.unit, copies: unit.copies, kept: value.slice(0, unit.start + unit.size).trimEnd() };
  }
  const lines = value.split("\n");
  const block = lineLoop(lines, looser ? CODE_REPEATS : LINE_REPEATS);
  if (block) {
    return { kind: "line", unit: block.lines.join("\n"), copies: block.copies, kept: lines.slice(0, block.end + 1).join("\n").trimEnd() };
  }
  return null;
}

// Looked for at most once in this many new characters, while it streams.
export const LOOP_CHECK_CHARS = 48;

export const LOOP_STOPPED = "Stopped: the model kept repeating itself.";
