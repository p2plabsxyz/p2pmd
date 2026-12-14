// A note turns into slides when it has a line of three dashes alone. Told how
// to write slides for every prompt, a model put such lines into a table it
// was asked for, and the note, and then the site made from it, came out as
// slides.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { buildMessages, chooseMode, formatFor, hasSlideMarks, modeFor, toSlides, wantsSlides, withoutPlaceholders, withoutSlideMarks } from "../ai-text.js";
import { editScope } from "../ai-edit.js";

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
    const [system, user] = buildMessages("new", prompt, "", memory, { format: formatFor(prompt, "", "new") });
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
    const [system] = buildMessages("new", "Make slides about the fastest animals", "", "", { format: "slides" });
    assert.match(system.content, /a line with only --- on it, with an empty line before it and an empty line after it/);
    const deck = "# Fastest animals\n\n---\n\n# Peregrine falcon\n\n389 km/h";
    assert.equal(hasSlideMarks(deck), true);
  });

  it("edits slides as slides, and a document as a document", () => {
    const deck = "# One\n\n---\n\n# Two";
    const [deckSystem] = buildMessages("edit", "fix the typos", deck, "", { format: formatFor("fix the typos", deck, "edit") });
    assert.match(deckSystem.content, /a line with only --- on it/);
    const doc = "# Notes\n\nSome text.";
    const [docSystem] = buildMessages("edit", "add a table", doc, "", { format: formatFor("add a table", doc, "edit") });
    assert.doesNotMatch(docSystem.content, /---|slide/i);
  });

  it("leaves a document with no marks as it is", () => {
    const text = "# Title\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n--- not a mark\n----";
    assert.equal(withoutSlideMarks(text), text);
  });

  it("only rewrites the dashes in a document that slides were not asked for", async () => {
    const source = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.match(source, /const format = formatFor\(asks, source, mode\);\n\s+const slides = format === "slides";/);
    assert.equal(formatFor("fix the typos", "# One\n\n---\n\n# Two", "edit"), "slides");
    assert.equal(formatFor("fix the typos", "# Notes", "edit"), "");
    assert.equal(formatFor("Make slides about bees", "", "new"), "slides");
    assert.equal(formatFor("Make slides about bees", "# Notes", "question"), "");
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

  it("tells the model the exact format, with a sample that splits and has no speaker notes to copy", () => {
    const [system] = buildMessages("new", "Make slides about bees", "", "", { format: "slides" });
    assert.match(system.content, /a line with only --- on it, with an empty line before it and an empty line after it/);
    const mark = "Example of the format only. Write your own words, never these:\n\n";
    const sample = system.content.slice(system.content.indexOf(mark) + mark.length);
    assert.deepEqual(slidesOf(sample).map((s) => s.split("\n")[0]), ["# Title of the talk", "## First point", "## Thank you"]);
    assert.equal(toSlides(sample), "# Title of the talk\n\n---\n\n## First point\n\n---\n\n## Thank you\n\nQuestions?");
    // The sentence a small model copied into notes is gone, from a new deck and an edit.
    assert.doesNotMatch(system.content, /Say who you are/);
    assert.doesNotMatch(sample, /Speaker notes/);
    const [edit] = buildMessages("edit", "Make it slides", "# Bees", "", { format: "slides" });
    assert.doesNotMatch(edit.content, /Say who you are/);
  });

  // "Rewrite the selected text" in a slides note came back with
  // "<!-- Speaker notes: Say who you are. -->" in it: the prompt's own
  // sample line.
  it("takes a line copied from the sample, and the old sample line, out of what the model wrote", () => {
    const copied = "# Bees\n\nOne line about it\n\n---\n\n## Why they matter\n\n- A short point\n- They pollinate\n- Another short point\n\n<!-- Speaker notes: Say who you are. -->\n\n---\n\n## Thanks\n\nQuestions?";
    const clean = withoutPlaceholders(copied);
    assert.doesNotMatch(clean, /One line about it|A short point|Another short point|Say who you are/);
    assert.match(clean, /# Bees/);
    assert.match(clean, /- They pollinate/);
    assert.doesNotMatch(toSlides(copied), /A short point|One line about it|Say who you are/);
    // A person's own lines, links and speaker notes stay.
    const own = "# Plan\n\n- [ ] buy seeds\n- A short point about bees\n- One line about it, and more\n\n<!-- Speaker notes: Say hello. -->";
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

  // A small model wrote "<!-- Speaker notes: -->" under slides it had
  // nothing to say about, and they stayed in the note.
  it("drops speaker notes with nothing in them, and keeps the ones that say something", () => {
    const answer = "# Bees\n\n- They make honey\n\n<!-- Speaker notes: -->\n\n---\n\n## Hives\n\n- Wax\n\n<!-- Speaker notes: Show the hive photo. -->\n\n---\n\n## Thanks\n\n<!--Presenter notes:...-->\n**Speaker notes:** ...";
    assert.equal(toSlides(answer), "# Bees\n\n- They make honey\n\n---\n\n## Hives\n\n- Wax\n\n<!-- Speaker notes: Show the hive photo. -->\n\n---\n\n## Thanks");
    // The note's own empty notes stay as it had them.
    const part = "## Plan\n\n- One\n\n<!-- Speaker notes: -->";
    assert.equal(toSlides("## Plan\n\n- One\n- Two\n\n<!-- Speaker notes: -->", { original: part, whole: false }), "## Plan\n\n- One\n- Two\n\n<!-- Speaker notes: -->");
  });

  it("puts notes on a slide of their own with the slide before, and drops a slide said twice", () => {
    const looped = "# Q3\n- Grow\n\n---\n<!-- Speaker notes: Targets. -->\n\n---\n# Q3\n- Grow\n\n---\n# Risks\n- Delays";
    assert.deepEqual(slidesOf(toSlides(looped)), ["# Q3\n- Grow\n\n<!-- Speaker notes: Targets. -->", "# Risks\n- Delays"]);
  });

  it("makes the answer slides before it goes into the note, new or edited", async () => {
    const source = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.match(source, /const oneLine = scope\?\.kind === "heading" \|\| scope\?\.kind === "title";/);
    assert.match(source, /else if \(mode !== "question" && !oneLine\) \{/);
    assert.match(source, /const whole = !scope \|\| \(scope\.kind === "note" && wantsSlides\(asks\)\);/);
    assert.match(source, /output = toSlides\(scope \? withoutChatter\(output, \{ original: part \}\) : output, \{ original: part, whole \}\)\.trim\(\);/);
  });
});

// "create slides from the project ideas we discussed" came out as no slides.
// Asked in another language the ask was not seen as one for slides at all,
// "slides from my notes" was answered in the panel, a note with an "Ideas"
// section got a deck in that section with the rest of the note on its first
// slide, and the deck that did go in stayed out of sight in the Edit view.
describe("slides asked in a person's own words", () => {
  const NOTE = "# Weekly notes\n\nMet with Sam about the town project.\n\n## To do\n\n- Ask the library about a room\n\n## Ideas\n\n- Offline recipe swap\n- Garden planner\n";

  it("knows slides asked for in the languages PeerSky comes in", () => {
    const asks = ["crea una presentación sobre la energía solar", "Haz diapositivas de mis notas", "Erstelle Folien über Bienen", "Mach eine Präsentation", "maak dia's over bijen", "fais une présentation sur les abeilles", "faça uma apresentação sobre abelhas", "fai delle diapositive", "zrób slajdy o pszczołach", "Arılar hakkında slaytlar hazırla", "сделай слайды про пчёл", "зроби презентацію", "ミツバチのスライドを作って", "做一个关于蜜蜂的幻灯片", "製作蜜蜂簡報", "벌에 대한 슬라이드 만들어", "ทำสไลด์เรื่องผึ้ง", "मधुमक्खियों पर स्लाइड बनाओ", "মৌমাছি নিয়ে স্লাইড বানাও", "درباره زنبور اسلاید بساز", "شہد کی مکھیوں پر سلائیڈز بنائیں", "اصنع عرض تقديمي عن النحل", "tạo trang chiếu về ong", "buat presentasi tentang lebah"];
    for (const prompt of asks) assert.equal(wantsSlides(prompt), true, prompt);
  });

  it("never takes a cover letter, foil or slices for slides", () => {
    const others = ["escribe una carta de presentación para un trabajo", "escreva uma carta de apresentação", "scrivi una lettera di presentazione", "Kartoffeln in Folie backen", "Folienkartoffeln mit Quark", "شرائح البطاطس المقلية", "a recipe with potato slices", "the slider settings", "Escribe una receta"];
    for (const prompt of others) assert.equal(wantsSlides(prompt), false, prompt);
  });

  it("makes slides of a note when slides are asked for with no other verb, in any language", () => {
    for (const prompt of ["slides from my notes", "Slides about the ideas, please", "Haz diapositivas de mis notas", "ミツバチのスライドを作って"]) {
      assert.equal(chooseMode(prompt, NOTE), "edit", prompt);
    }
    // A question about slides, or an ask that only reads them, is answered.
    for (const prompt of ["What are slides?", "Summarize the slides", "Explain slide 3", "presentation tips", "Thanks!"]) {
      assert.equal(chooseMode(prompt, NOTE), "question", prompt);
    }
  });

  it("makes the whole note the deck, never one section of it", async () => {
    const prompt = "create slides from the project ideas we discussed";
    assert.equal(editScope(NOTE, prompt).kind, "section");
    assert.equal(editScope(NOTE, prompt, { wholeNote: true }).kind, "note");
    // Text the person selected is still what the edit is about.
    const at = NOTE.indexOf("- Offline");
    assert.equal(editScope(NOTE, prompt, { selStart: at, selEnd: at + 10, wholeNote: true }).kind, "selection");
    const source = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.match(source, /editScope\(source, asks, \{ \.\.\.freshSelection\(\), wholeNote: makesOver\(asks, source, mode\) \}\)/);
  });

  it("shows the slides of a note it made into a deck, as the slides button does", async () => {
    const generator = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.match(generator, /if \(record\.applied && hasSlideMarks\(markdownInput\.value\) && \(fresh \|\| !hasSlideMarks\(source\)\)\) document\.dispatchEvent\(new CustomEvent\("p2pmd:became-slides"\)\);/);
    const layout = await readFile(new URL("../layout.js", import.meta.url), "utf8");
    assert.match(layout, /for \(const made of \["p2pmd:became-slides", "p2pmd:became-paper"\]\) \{\n\s+document\.addEventListener\(made, \(\) => \{\n\s+if \(view === "edit"\) setView\("split"\);/);
  });
});
