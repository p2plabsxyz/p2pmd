// A note turns into slides when it has a line of three dashes alone. Told how
// to write slides for every prompt, a model put such lines into a table it
// was asked for, and the note, and then the site made from it, came out as
// slides.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { buildMessages, hasSlideMarks, modeFor, toSlides, wantsSlides, withoutPlaceholders, withoutSlideMarks } from "../ai-text.js";

// A real run, kept to try again: AI Chat listed the ten fastest animals, then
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
    assert.match(system.content, /a line with only --- on it, with an empty line before it and an empty line after it/);
    const deck = "# Fastest animals\n\n---\n\n# Peregrine falcon\n\n389 km/h";
    assert.equal(hasSlideMarks(deck), true);
  });

  it("edits slides as slides, and a document as a document", () => {
    const deck = "# One\n\n---\n\n# Two";
    const [deckSystem] = buildMessages("edit", "fix the typos", deck, "", { slides: hasSlideMarks(deck) });
    assert.match(deckSystem.content, /a line with only --- on it/);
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

// Local AI was asked for slides and the deck came out wrong. The prompt's own
// example had no empty lines around its ---, and the slides view and Export
// slides split only at a --- with an empty line on each side, so a deck
// written like the example stayed one slide. A small model also numbers its
// slides, writes front matter, puts speaker notes in plain text, or leaves
// the --- out altogether. What it writes is made into slides before it goes
// into the note.
describe("slides the way the slides view splits them", () => {
  // The slides view and Export slides (p2p.js), and the phone's own rule
  // (a --- with an empty line before it).
  const SPLIT = /\n\n---\n\n|^---\n\n|\n\n---$|^<!-- slide -->$/gm;
  const slidesOf = (md) => md.split(SPLIT).map((s) => s.trim()).filter(Boolean);

  it("splits as the slides view does", async () => {
    const source = await readFile(new URL("../p2p.js", import.meta.url), "utf8");
    assert.ok(source.includes("const slideDelimiters = /\\n\\n---\\n\\n|^---\\n\\n|\\n\\n---$|^<!-- slide -->$/gm;"));
  });

  it("tells the model the exact format, with a shape that splits and no sentence it could copy", () => {
    const [system] = buildMessages("new", "Make slides about bees", "", "", { slides: true });
    assert.match(system.content, /a line with only --- on it, with an empty line before it and an empty line after it/);
    const mark = "Never write the brackets or the words inside them:\n\n";
    const shape = system.content.slice(system.content.indexOf(mark) + mark.length);
    assert.deepEqual(slidesOf(shape).map((s) => s.split("\n")[0]), ["# [title]", "## [heading]", "## [last heading]"]);
    // Every line of the shape is a rule mark or a placeholder in brackets:
    // nothing reads as a slide's own words.
    for (const line of shape.split("\n").filter((l) => l.trim() && l.trim() !== "---")) {
      assert.match(line, /^(?:#{1,2} |- )?\[[a-z ]+\]$/, line);
    }
    // The sample sentence a small model copied into notes is gone.
    assert.doesNotMatch(system.content, /Say who you are|Title of the talk|Thank you|Questions\?/);
    const [edit] = buildMessages("edit", "Make it slides", "# Bees", "", { slides: true });
    assert.doesNotMatch(edit.content, /Say who you are/);
  });

  // "Rewrite the selected text" in a slides note came back with
  // "<!-- Speaker notes: Say who you are. -->" in it: the prompt's own
  // sample line.
  it("takes a placeholder copied from the shape, and the old sample line, out of what the model wrote", () => {
    const copied = "# Bees\n\n[one line about it]\n\n---\n\n## [heading]\n\n- [point]\n- They pollinate\n\n<!-- Speaker notes: Say who you are. -->\n\n---\n\n## Thanks\n\n[closing line]";
    const clean = withoutPlaceholders(copied);
    assert.doesNotMatch(clean, /\[(?:title|one line about it|heading|point|last heading|closing line)\]|Say who you are/);
    assert.match(clean, /# Bees/);
    assert.match(clean, /- They pollinate/);
    assert.doesNotMatch(toSlides(copied), /\[point\]|\[closing line\]|Say who you are/);
    // A person's own brackets, links and speaker notes stay.
    const own = "# Plan\n\n- [ ] buy seeds\n- [docs](https://example.com)\n- [point] of no return\n\n<!-- Speaker notes: Say hello. -->";
    assert.equal(withoutPlaceholders(own), own);
    assert.equal(withoutPlaceholders("no change"), "no change");
  });

  it("puts empty lines around a --- written right under a slide", () => {
    // What the test model (Qwen3.5 0.8B) wrote for "slides for my team
    // meeting about the Q3 roadmap": the title, then one slide for the rest.
    const answer = "# Q3 Roadmap\n\n---\n## 1. Objectives\n- Faster delivery\n---\n## 2. Risks\n| Risk | Fix |\n| :--- | :--- |\n| Delays | Buffer |\n---\n## 3. Q&A\n- Questions";
    assert.equal(slidesOf(answer).length, 2);
    const deck = toSlides(answer);
    assert.deepEqual(slidesOf(deck).map((s) => s.split("\n")[0]), ["# Q3 Roadmap", "## 1. Objectives", "## 2. Risks", "## 3. Q&A"]);
    assert.match(deck, /\| Risk \| Fix \|\n\| :--- \| :--- \|\n\| Delays \| Buffer \|/);
  });

  it("splits a deck with no line between slides at its headings", () => {
    const answer = "# How Bees Make Honey\n\n## Collecting nectar\nBees fly out.\n\n### On the way\n- Flowers\n\n## In the hive\nThey fan it.";
    assert.equal(hasSlideMarks(answer), false);
    assert.deepEqual(slidesOf(toSlides(answer)).map((s) => s.split("\n")[0]), ["# How Bees Make Honey", "## Collecting nectar", "## In the hive"]);
    // One slide's worth still shows as slides.
    const one = toSlides("# Only one\n\nSome words");
    assert.equal(hasSlideMarks(one), true);
    assert.deepEqual(slidesOf(one), ["# Only one\n\nSome words"]);
  });

  it("takes out labels, front matter and plain speaker notes, and leaves code alone", () => {
    const answer = "---\nmarp: true\ntitle: Solar\n---\n\n### Slide 1: Title Slide\n**Title:** Solar Energy\n**Speaker notes:** Welcome everyone.\n***\n## Slide 2: How it works\n- Panels\n\n```yaml\n---\ncells: 60\n```\n<!--slide-->\n**Slide 3: Thank you**\nQuestions?";
    assert.equal(toSlides(answer), "# Solar Energy\n<!-- Speaker notes: Welcome everyone. -->\n\n---\n\n## How it works\n- Panels\n\n```yaml\n---\ncells: 60\n```\n\n---\n\n## Thank you\nQuestions?");
  });

  it("keeps a part of a deck in its place, and the note's own headings", () => {
    const part = "# Plan\n\n- One\n- Two\n\n---";
    assert.equal(toSlides("# Plan\n- One\n- Two\n- Three", { original: part, whole: false }), "# Plan\n- One\n- Two\n- Three\n\n---");
    const note = "Agenda\n---\n- Coffee\n\n---\n\n# End";
    assert.equal(toSlides("Agenda\n---\n- Coffee\n- Tea\n\n---\n\n# End", { original: note }), "Agenda\n---\n- Coffee\n- Tea\n\n---\n\n# End");
  });

  it("puts notes on a slide of their own with the slide before, and drops a slide said twice", () => {
    const looped = "# Q3\n- Grow\n\n---\n<!-- Speaker notes: Targets. -->\n\n---\n# Q3\n- Grow\n\n---\n# Risks\n- Delays";
    assert.deepEqual(slidesOf(toSlides(looped)), ["# Q3\n- Grow\n\n<!-- Speaker notes: Targets. -->", "# Risks\n- Delays"]);
  });

  it("makes the answer slides before it goes into the note, new or edited", async () => {
    const source = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.match(source, /else if \(mode !== "question" && scope\?\.kind !== "heading"\) \{/);
    assert.match(source, /const whole = !scope \|\| \(scope\.kind === "note" && wantsSlides\(prompts\.join\("\\n"\)\)\);/);
    assert.match(source, /output = toSlides\(scope \? withoutChatter\(output, \{ original: part \}\) : output, \{ original: part, whole \}\)\.trim\(\);/);
  });
});
