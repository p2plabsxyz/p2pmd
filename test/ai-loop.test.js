// A small model wrote a line of the same emoji into a note until it ran out
// of words. Create with AI now stops it as soon as the answer repeats itself.
// ai-loop.js is the same file in P2PMD and PeerPad, and so is this test.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { findLoop, UNIT_REPEATS, SINGLE_REPEATS, LINE_REPEATS, CODE_REPEATS, LOOP_STOPPED } from "../ai-loop.js";

describe("a runaway loop", () => {
  it("is the same few characters again and again, as the 0.8B model's medals", () => {
    const answer = "# Fastest animals\n\n## Introduction\n\nSpeed matters.\n\n## " + "\u{1F3C5} ".repeat(60);
    const loop = findLoop(answer);
    assert.equal(loop.kind, "unit");
    assert.equal(loop.unit.trim(), "\u{1F3C5}");
    assert.ok(loop.copies >= 60);
    // Cut back to the first copy, the rest of the answer as it was.
    assert.equal(loop.kept, "# Fastest animals\n\n## Introduction\n\nSpeed matters.\n\n## \u{1F3C5}");
  });

  it("is caught at twelve copies, and not before", () => {
    assert.equal(findLoop("Hello " + "ha ".repeat(UNIT_REPEATS - 1)), null);
    assert.ok(findLoop("Hello " + "ha ".repeat(UNIT_REPEATS)));
  });

  // On a real run the model wrote the row of party emoji it was asked for,
  // then one drum emoji again and again.
  it("is one emoji again and again, past a row someone would ask for", () => {
    const row = "## Party\n\n" + "\u{1F389}".repeat(22) + "\n\n";
    assert.equal(findLoop(row), null);
    assert.equal(findLoop(row + "\u{1F941}".repeat(SINGLE_REPEATS - 1)), null);
    const loop = findLoop(row + "\u{1F941}".repeat(SINGLE_REPEATS));
    assert.equal(loop.unit, "\u{1F941}");
    assert.equal(loop.kept, row + "\u{1F941}");
  });

  it("is words over and over, with the last copy still coming", () => {
    const loop = findLoop("The cat sat on the mat. " + "the cat sat on ".repeat(14) + "the c");
    assert.ok(loop);
    assert.equal(loop.kept, "The cat sat on the mat. the cat sat on");
  });

  it("is the same line six times, or the same lines", () => {
    assert.equal(findLoop("Intro\n" + "I love fast animals.\n".repeat(LINE_REPEATS - 1)), null);
    const line = findLoop("Intro\n" + "I love fast animals.\n".repeat(LINE_REPEATS));
    assert.equal(line.kind, "line");
    assert.equal(line.kept, "Intro\nI love fast animals.");
    const block = findLoop("Intro\n\n" + "The cheetah is fast.\n\n".repeat(7));
    assert.equal(block.kept, "Intro\n\nThe cheetah is fast.");
    const pair = findLoop("Q\n" + "Cheetah\nFalcon\n".repeat(6));
    assert.equal(pair.unit, "Cheetah\nFalcon");
  });

  // What the 0.8B model did on a real run: two paragraphs said in turn,
  // a blank line after each.
  it("is two paragraphs said in turn, blank lines between", () => {
    const cheetah = "The top speed of the cheetah is measured during bursts rather than sustained running.";
    const falcon = "The top speed of the peregrine falcon is measured during bursts rather than sustained running.";
    const loop = findLoop(`# Fastest animals\n\n${`${cheetah}\n\n${falcon}\n\n`.repeat(6)}`);
    assert.equal(loop.unit, `${cheetah}\n${falcon}`);
    assert.equal(loop.kept, `# Fastest animals\n\n${cheetah}\n\n${falcon}`);
  });

  it("is a line too long to be a unit, said again and again", () => {
    const sentence = "The peregrine falcon is the fastest animal on the planet when it dives.";
    assert.ok(findLoop(`Facts:\n${(sentence + "\n").repeat(6)}`));
  });

  it("never splits an emoji in two", () => {
    const loop = findLoop("x\u{1F3C5}" + "\u{1F3C5}".repeat(30));
    assert.ok(!/[\uD800-\uDBFF]$/.test(loop.kept));
  });

  it("says so plainly", () => {
    assert.equal(LOOP_STOPPED, "Stopped: the model kept repeating itself.");
  });
});

describe("repeating on purpose", () => {
  it("leaves a table of similar rows alone, and its border row", () => {
    const rows = Array.from({ length: 30 }, (_, i) => `| Animal ${i} | ${i * 10} km/h | 12 years |`);
    assert.equal(findLoop(`| Animal | Speed | Lifespan |\n|${"---|".repeat(14)}\n${rows.join("\n")}\n`), null);
    // Rows the same as one another: a blank sheet to fill in.
    assert.equal(findLoop(`| Day | Task |\n| --- | --- |\n${"|  |  |\n".repeat(20)}`), null);
    assert.equal(findLoop(`| Day | Task |\n| --- | --- |\n${"| TBD | TBD |\n".repeat(LINE_REPEATS * 2 - 1)}`), null);
  });

  it("leaves rules and separators alone", () => {
    assert.equal(findLoop(`Title\n${"=".repeat(60)}\n\nText\n\n${"-".repeat(80)}\n\n***\n\n${"*".repeat(40)}\n`), null);
    assert.equal(findLoop(`Chapter one ${".".repeat(50)} 5`), null);
    assert.equal(findLoop("---\n\n---\n\n---\n\n---\n\n---\n\n---\n\n---\n"), null);
  });

  it("leaves lists of short items alone, empty ones too", () => {
    assert.equal(findLoop(Array.from({ length: 40 }, (_, i) => `- Item ${i + 1}`).join("\n") + "\n"), null);
    assert.equal(findLoop("- [ ]\n".repeat(20)), null);
    assert.equal(findLoop(["- Eggs", "- Milk", "- Eggs", "- Bread", "- Milk", "- Eggs", "- Rice"].join("\n")), null);
  });

  it("leaves code alone: closing braces and tags, indents, a board of cells", () => {
    assert.equal(findLoop("function a() {\n  if (x) {\n" + "}\n".repeat(12)), null);
    assert.equal(findLoop("<main>\n" + "</div>\n".repeat(12)), null);
    assert.equal(findLoop("end\nend\nend\nend\nend\nend\nend\n"), null);
    assert.equal(findLoop("def a():\n" + " ".repeat(40) + "return 1"), null);
    const board = "<div class=\"board\">\n" + "  <div class=\"cell\"></div>\n".repeat(9) + "</div>\n";
    assert.equal(findLoop(board, { code: true }), null);
    const chess = "<div id=\"board\">" + "<div class=\"square\"></div>".repeat(64);
    assert.equal(findLoop(chess, { code: true }), null);
    const zeros = "const grid = [" + "0, ".repeat(64) + "0];";
    assert.equal(findLoop(zeros, { code: true }), null);
  });

  it("still stops code that runs away", () => {
    assert.ok(findLoop("let a = 1;\n" + "console.log(a);\n".repeat(CODE_REPEATS), { code: true }));
    assert.ok(findLoop("<p>" + "\u{1F578}️".repeat(CODE_REPEATS + 1), { code: true }));
  });

  it("treats a note's code block as code", () => {
    const note = "A tic-tac-toe board:\n\n```html\n<div class=\"board\">\n" + "  <div class=\"cell\"></div>\n".repeat(9);
    assert.equal(findLoop(note), null);
    // Closed again, the note is words once more.
    assert.ok(findLoop(note + "</div>\n```\n\n" + "Play again!\n".repeat(LINE_REPEATS)));
  });

  it("leaves short runs in words alone", () => {
    assert.equal(findLoop("Ratings: ⭐️⭐️⭐️⭐️⭐️ and very very very fast."), null);
    assert.equal(findLoop("0.000000000001 is small, 1,000,000,000,000 is big, and 1111111111 is ones."), null);
    assert.equal(findLoop("Zzzzzzzzzzzzz, the cat sleeps."), null);
    assert.equal(findLoop(""), null);
    assert.equal(findLoop(null), null);
  });
});
