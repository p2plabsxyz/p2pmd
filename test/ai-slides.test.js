// A note turns into slides when it has a line of three dashes alone. Told how
// to write slides for every prompt, a model put such lines into a table it
// was asked for, and the note, and then the site made from it, came out as
// slides.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { buildMessages, hasSlideMarks, modeFor, wantsSlides, withoutSlideMarks } from "../ai-text.js";

// His run, kept to try again: AI Chat listed the ten fastest animals, then
// P2PMD's AI was asked for a table of them, and the note was made into a site.
const FASTEST_ANIMALS = {
  memory: "\n\nThe user's recent activity across PeerSky apps (use as context when relevant):\n" +
    "[ai-chat 2026-11-16T10:02] user: top 10 fastest animals\n" +
    "[ai-chat 2026-11-16T10:02] assistant: 1. Peregrine falcon 2. Golden eagle 3. White-throated needletail 4. Frigatebird 5. Spur-winged goose 6. Cheetah 7. Sailfish 8. Pronghorn 9. Marlin 10. Springbok",
  prompt: "Make a table of these animals with their speed and lifespan",
  // What a small model wrote back: a table, with lines of dashes around it.
  answer: [
    "# The 10 Fastest Animals",
    "",
    "| Animal | Top speed | Lifespan |",
    "| --- | --- | --- |",
    "| Peregrine falcon | 389 km/h | 15 to 20 years |",
    "| Golden eagle | 320 km/h | 30 years |",
    "| Cheetah | 120 km/h | 10 to 12 years |",
    "",
    "---",
    "",
    "Speeds",
    "---",
    "Top speeds are the fastest recorded.",
    "",
    "```yaml",
    "---",
    "source: field guides",
    "```",
    "<!-- slide -->",
    "---"
  ].join("\n")
};

describe("fastest animals: table with speed and lifespan, then a site", () => {
  it("does not tell the model about slides", () => {
    const { prompt, memory } = FASTEST_ANIMALS;
    assert.equal(wantsSlides(prompt), false);
    assert.equal(modeFor([prompt], ""), "new");
    const [system, user] = buildMessages("new", prompt, "", memory, { slides: wantsSlides(prompt) });
    assert.doesNotMatch(system.content, /---|slide/i);
    assert.equal(user.content, prompt);
    assert.match(system.content, /fastest animals/);
  });

  it("keeps the table and the lines across, and the note stays a document", () => {
    const note = withoutSlideMarks(FASTEST_ANIMALS.answer);
    assert.equal(hasSlideMarks(FASTEST_ANIMALS.answer), true);
    assert.equal(hasSlideMarks(note), false);
    // The table is as it was.
    assert.match(note, /\| Animal \| Top speed \| Lifespan \|\n\| --- \| --- \| --- \|\n\| Peregrine falcon/);
    // A line across stays one, drawn by *** instead.
    assert.match(note, /\| 10 to 12 years \|\n\n\*\*\*\n/);
    // Words with dashes under them were a heading, and still are.
    assert.match(note, /\n## Speeds\nTop speeds/);
    // A code block keeps its dashes, with a space after them that the note
    // does not take for a slide.
    assert.match(note, /```yaml\n--- \nsource: field guides\n```/);
    assert.doesNotMatch(note, /<!-- slide -->/);
  });

  it("publishes as a page: the site is made as slides only from a note with slide marks", async () => {
    const source = await readFile(new URL("../p2p.js", import.meta.url), "utf8");
    assert.match(source, /const html = isSlideMode \? await buildSlidesHtml\(markdown\) : await buildPublishHtml\(markdown\);/);
    const editor = await readFile(new URL("../noteEditor.js", import.meta.url), "utf8");
    assert.match(editor, /const SLIDE_MARKER_RE = \/\^---\$\|\^<!-- slide -->\$\/m;/);
    assert.equal(hasSlideMarks(withoutSlideMarks(FASTEST_ANIMALS.answer)), false);
  });
});

describe("slides when asked for", () => {
  it("knows a request for slides", () => {
    for (const prompt of ["Make slides about the fastest animals", "a slide deck on cheetahs", "Turn this into a presentation", "5 slide overview", "Make a keynote"]) {
      assert.equal(wantsSlides(prompt), true, prompt);
    }
    for (const prompt of ["Make a table of animals", "Write a README", "List the fastest birds", "Slide the second row up", ""]) {
      assert.equal(wantsSlides(prompt), prompt === "Slide the second row up", prompt);
    }
  });

  it("tells the model how to write them, and keeps the marks", () => {
    const [system] = buildMessages("new", "Make slides about the fastest animals", "", "", { slides: true });
    assert.match(system.content, /Use '---' to separate slides/);
    const deck = "# Fastest animals\n\n---\n\n# Peregrine falcon\n\n389 km/h";
    assert.equal(hasSlideMarks(deck), true);
  });

  it("edits slides as slides, and a document as a document", () => {
    const deck = "# One\n\n---\n\n# Two";
    const [deckSystem] = buildMessages("edit", "fix the typos", deck, "", { slides: hasSlideMarks(deck) });
    assert.match(deckSystem.content, /'---' to separate slides/);
    const doc = "# Notes\n\nSome text.";
    const [docSystem] = buildMessages("edit", "add a table", doc, "", { slides: hasSlideMarks(doc) || wantsSlides("add a table") });
    assert.doesNotMatch(docSystem.content, /---|slide/i);
  });

  it("leaves a document with no marks as it is", () => {
    const text = "# Title\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n--- not a mark\n----";
    assert.equal(withoutSlideMarks(text), text);
  });

  it("only rewrites the dashes in a document that slides were not asked for", async () => {
    const source = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.match(source, /const slides = wantsSlides\(prompts\.join\("\\n"\)\) \|\| \(mode === "edit" && hasSlideMarks\(source\)\);/);
    assert.match(source, /if \(!slides\) text = withoutSlideMarks\(text\);/);
    assert.match(source, /if \(!slides\) output = withoutSlideMarks\(output\)\.trim\(\);/);
  });
});
