// "i asked to create a paper but it did not write in our paper format..
// also the slides": asked for a paper, a model wrote a plain note that showed
// as one, and asked for slides in a note with the slides template in it, it
// kept "Welcome to Your Presentation" and "Key Points" around its own.
// The asks and answers here are real runs with Qwen3.5 0.8B, cut short.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { askedFormat, buildMessages, chooseMode, EDIT_PAPER, formatFor, hasPaperMark, makesOver, PAPER_MARK, toPaper, toSlides, wantsPaper, wantsSlides, withoutChatter } from "../ai-text.js";
import { isUntouchedTemplate, SLIDES_TEMPLATE, TEMPLATES } from "../templates.js";
import { editScope, planEdit } from "../ai-edit.js";

const NOTE = "# Water notes\n\nWater goes up as vapor when the sun heats seas and lakes.\nIt cools high up and makes clouds.\n";
const PAPER = PAPER_MARK + "\n\n## Bees\n\n**Your Name**\n\n### Abstract\n\nBees make honey.\n\n### 1. Introduction\n\nNectar comes first.";
const sampleOf = (system) => system.slice(system.indexOf("never these:\n\n") + "never these:\n\n".length);

describe("a paper asked in a person's own words", () => {
  it("knows a paper asked for in the languages PeerSky comes in, as its Research Paper template is called there", () => {
    const asks = [
      "a short paper on how bees make honey", "Write a research paper about rivers", "Write a paper.", "an IEEE style paper on tides", "make this a scientific paper",
      "Escribe un artículo de investigación sobre las abejas", "Escreva um artigo científico sobre abelhas", "Rédige un article de recherche sur les abeilles",
      "Scrivi un articolo di ricerca sulle api", "Schreibe eine Forschungsarbeit über Bienen", "Schrijf een onderzoekspaper over bijen", "Napisz pracę naukową o pszczołach",
      "Напиши научную статью о пчёлах", "Напиши наукову статтю про бджіл", "Arılar hakkında bir araştırma makalesi yaz", "Tulis makalah penelitian tentang lebah",
      "Viết bài nghiên cứu về ong", "ミツバチの研究論文を書いて", "写一篇关于蜜蜂的研究论文", "寫一篇關於蜜蜂的研究論文", "벌에 대한 연구 논문을 써 줘", "เขียนงานวิจัยเรื่องผึ้ง",
      "मधुमक्खियों पर एक रिसर्च पेपर लिखो", "मधुमक्षिकाणां विषये शोधपत्रम् लिखतु", "মৌমাছি নিয়ে একটি গবেষণাপত্র লেখো", "اكتب ورقة بحثية عن النحل", "یک مقاله پژوهشی درباره زنبور بنویس", "شہد کی مکھیوں پر ایک تحقیقی مقالہ لکھیں"
    ];
    for (const prompt of asks) assert.equal(askedFormat(prompt), "paper", prompt);
    for (const prompt of asks) assert.equal(wantsPaper(prompt), true, prompt);
    // The note itself, or paper of another kind, is no paper to write.
    const others = ["make a paper plane", "how much toilet paper do we need", "fold my paper", "fix the typos in the paper", "a paper bag craft", "read the newspaper", "pick a wallpaper", "a list of papers on bees", "explain IEEE 754", "A packing list for a hike"];
    for (const prompt of others) assert.equal(askedFormat(prompt), "", prompt);
  });

  it("writes what was named first: slides about a paper are slides, a paper about talks is a paper", () => {
    assert.equal(askedFormat("a presentation about my research paper"), "slides");
    assert.equal(askedFormat("slides from this research paper"), "slides");
    assert.equal(askedFormat("a research paper on presentation skills"), "paper");
    assert.equal(wantsSlides("a research paper on presentation skills"), false);
    assert.equal(askedFormat("slides on the water cycle"), "slides");
  });

  it("makes a paper of a note when one is asked for, and answers a question about one", () => {
    for (const prompt of ["a research paper from my notes", "Escribe un artículo científico con esto", "研究論文にして"]) assert.equal(chooseMode(prompt, NOTE), "edit", prompt);
    for (const prompt of ["What is a research paper?", "Summarize the paper", "Is this a good paper?"]) assert.equal(chooseMode(prompt, NOTE), "question", prompt);
  });

  it("writes a paper when one is asked for, or the note is one, and never for an answer", () => {
    assert.equal(formatFor("a short paper on how bees make honey", "", "new"), "paper");
    assert.equal(formatFor("fix the typos", PAPER, "edit"), "paper");
    assert.equal(formatFor("fix the typos", NOTE, "edit"), "");
    assert.equal(formatFor("a research paper from my notes", NOTE, "question"), "");
    assert.equal(formatFor("slides from this", PAPER, "edit"), "slides");
    assert.equal(hasPaperMark("  <!--ieee-->\n## Bees"), true);
    assert.equal(hasPaperMark("## Bees\n\n<!-- ieee -->"), false);
    // A note made over: one that is not a paper yet. A paper edited stays one.
    assert.equal(makesOver("a research paper from my notes", NOTE, "edit"), true);
    assert.equal(makesOver("make the research paper shorter", PAPER, "edit"), false);
    assert.equal(makesOver("fix the typos", NOTE, "edit"), false);
    assert.equal(makesOver("a short paper on bees", "", "new"), false);
  });
});

describe("a paper as P2PMD lays it out", () => {
  it("tells the model the exact format, with a short sample the layout reads as a paper", () => {
    const [system, user] = buildMessages("new", "a short paper on how bees make honey", "", "", { format: "paper" });
    assert.match(system.content, /The first line is <!-- ieee --> alone\./);
    assert.match(system.content, /Under it, the author in bold: the name the user gave, or Your Name\./);
    assert.match(system.content, /Last, ### References: a list numbered \[1\], \[2\], with only sources you are sure exist\./);
    assert.equal(user.content, "a short paper on how bees make honey");
    const sample = sampleOf(system.content);
    assert.ok(sample.length < 600, "short, as a small model follows a sample better than rules");
    assert.deepEqual(sample.split("\n").filter((line) => /^(?:<!--|#)/.test(line)), ["<!-- ieee -->", "## Title of the paper", "### Abstract", "### 1. Introduction", "### 2. Background", "### 3. Discussion", "### 4. Conclusion", "### References"]);
    // Already in shape: nothing to fix, and its lines copied as they stand go.
    assert.equal(toPaper(sample, { prompt: "a paper" }).split("\n").filter((line) => /^(?:<!--|#|\*\*)/.test(line)).join("\n"), sample.split("\n").filter((line) => /^(?:<!--|#|\*\*)/.test(line)).join("\n"));
    assert.doesNotMatch(toPaper(sample), /One paragraph that sums up the paper|A source the paper uses/);
    // A note of another kind hears nothing of papers or slides.
    const [plain] = buildMessages("new", "A packing list for a hike", "", "", { format: "" });
    assert.doesNotMatch(plain.content, /ieee|research paper|---/i);
  });

  it("edits a paper as a paper, and makes a note over from the note itself", () => {
    const [edit, ask] = buildMessages("edit", "fix the typos", PAPER, "", { format: "paper" });
    assert.match(edit.content, /You are a document editor/);
    assert.ok(edit.content.endsWith(EDIT_PAPER));
    assert.equal(ask.content, "Edit instruction: fix the typos\n\nDocument:\n" + PAPER);
    // Told to edit the note into a paper, a small model kept the note and
    // added to it: it gets the note as what to write the paper from.
    const [made, from] = buildMessages("edit", "a research paper from my notes", NOTE, "", { format: "paper", makeOver: true });
    assert.match(made.content, /^You write the document the user asks for/);
    assert.match(made.content, /Write a research paper in Markdown, in this exact format/);
    assert.equal(from.content, "a research paper from my notes\n\nThe note to make it from:\n\n" + NOTE);
  });

  it("makes a note over into a paper with the mark on top, not under the note's old heading", () => {
    // What the 0.8B wrote for "turn this into a research paper" on the scratch desktop, cut short.
    const answer = "<!-- ieee -->\n\n## Water Notes\n\n**Your Name**\n\n### 1. Introduction\n\nWater goes up as vapor.\nIt falls as rain.\n\n### 2. Background\n\nThe cycle was debated.\n\n### 3. Conclusion\n\nWater moves.\n\n### References\n\n- [1] A book.";
    const scope = editScope(NOTE, ["turn this into a research paper"], { wholeNote: true });
    assert.equal(scope.kind, "note");
    const paper = toPaper(answer, { whole: true, original: NOTE, prompt: "turn this into a research paper" });
    const plan = planEdit(NOTE, paper, { note: NOTE, kind: scope.kind, keepTail: false });
    const made = plan.hunks.reduceRight((text, hunk) => text.slice(0, hunk.start) + hunk.text + text.slice(hunk.end), NOTE);
    assert.equal(hasPaperMark(made), true);
    assert.doesNotMatch(made, /Water notes/);
    // It had no abstract: its first section is one, and the rest are numbered anew.
    assert.equal(made, "<!-- ieee -->\n\n## Water Notes\n\n**Your Name**\n\n### Abstract\n\nWater goes up as vapor.\nIt falls as rain.\n\n### 1. Background\n\nThe cycle was debated.\n\n### 2. Conclusion\n\nWater moves.\n\n### References\n\n- [1] A book.");
    // A section edited keeps its heading when the model left only that out.
    assert.equal(planEdit("## Plan\n\n- One", "- One\n- Two", { kind: "section" }).text, "## Plan\n\n- One\n- Two");
  });

  it("gives a paper with no abstract the first paragraph of its first section as one", () => {
    const answer = "## Bees\n\n### Introduction\n\nBees make honey.\n\nThey live in hives.\n\n### Results\n\nMore bees.\n\n#### Hives\n\nWax.";
    assert.equal(toPaper(answer, { prompt: "a paper on bees" }), "<!-- ieee -->\n\n## Bees\n\n**Your Name**\n\n### Abstract\n\nBees make honey.\n\n### 1. Introduction\n\nThey live in hives.\n\n### 2. Results\n\nMore bees.\n\n#### 2.1 Hives\n\nWax.");
    // A list is no abstract, and a year in a heading is no number.
    assert.doesNotMatch(toPaper("## Bees\n\n### Introduction\n\n- One\n- Two\n\n### End\n\nDone.", { prompt: "a paper" }), /Abstract/);
    assert.match(toPaper("## Bees\n\n### 1. Intro\n\nBees.\n\n### 2. 2024 Results\n\nMore.", { prompt: "a paper" }), /### 1\. 2024 Results/);
    // Sections a model numbered 1, 2 and 4, as the 0.8B did, are numbered anew.
    const skipped = "## Water\n\n### Abstract\n\nWater moves.\n\n### Introduction\n\n#### 1. Background\n\nOld.\n\n#### 2. Discussion\n\nTalk.\n\n#### 4. Conclusion\n\nEnd.";
    assert.deepEqual(toPaper(skipped, { prompt: "a paper" }).split("\n").filter((line) => line.startsWith("#")), ["## Water", "### Abstract", "### 1. Introduction", "#### 1.1 Background", "#### 1.2 Discussion", "#### 1.3 Conclusion"]);
  });

  it("never puts the mark into a part of a paper that had none", () => {
    const part = "### 1. Introduction\n\nBees make honey.";
    assert.equal(toPaper("<!-- ieee -->\n\n### 1. Introduction\n\nBees make honey from nectar.", { whole: false, original: part }).trim(), "### 1. Introduction\n\nBees make honey from nectar.");
    // The part's own line of it stays, and a part from the top gets the mark back.
    const own = "### Markup\n\n```\n<!-- ieee -->\n```";
    assert.equal(toPaper(own + "\n\nMore.", { whole: false, original: own }), own + "\n\nMore.");
    assert.equal(toPaper("## Bees", { whole: false, original: PAPER_MARK + "\n\n## Old" }), PAPER_MARK + "\n\n## Bees");
  });

  it("keeps a model's paper as it wrote it, with a name it made up as Your Name", () => {
    const answer = "<!-- ieee -->\n\n## Honey Production and Extraction\n\n**Katherine T. Smith**\n\n### Abstract\n\nThis paper outlines how bees turn nectar into honey.\n\n### 1. Introduction\n\nHoney is food for the hive.\n\n### 2. Conclusion\n\nBees work hard.\n\n### References\n\n- [1] A book about bees.";
    assert.equal(toPaper(answer, { prompt: "a short paper on how bees make honey" }), answer.replace("Katherine T. Smith", "Your Name"));
    // A name the ask gave stays.
    assert.match(toPaper(answer.replace("Katherine T. Smith", "Maya Rao"), { prompt: "a paper on honey by Maya Rao" }), /\n\n\*\*Maya Rao\*\*\n\n### Abstract/);
  });

  it("makes a paper of one written as a plain note: the mark, the title, the author, the abstract, numbered sections", () => {
    const answer = "# How Bees Make Honey\n\nBees gather nectar from flowers and store it as honey, which feeds the colony through the winter months.\n\n### The Process of Pollination\nBees visit flowers for nectar.\n\n### The Role of Nectar and Honey\nNectar is a sugary liquid.\n\n#### In the hive\nBees fan it dry.\n\n### Conclusion\nIn summary, bees make honey from nectar.";
    assert.equal(toPaper(answer, { prompt: "a short paper on how bees make honey" }), [
      "<!-- ieee -->", "", "## How Bees Make Honey", "", "**Your Name**", "", "### Abstract", "",
      "Bees gather nectar from flowers and store it as honey, which feeds the colony through the winter months.", "",
      "### 1. The Process of Pollination", "Bees visit flowers for nectar.", "",
      "### 2. The Role of Nectar and Honey", "Nectar is a sugary liquid.", "", "#### 2.1 In the hive", "Bees fan it dry.", "",
      "### 3. Conclusion", "In summary, bees make honey from nectar."
    ].join("\n"));
    // A byline under the title stays apart from the paragraph after it.
    const byline = "# The Water Cycle\n\n**By Maya Rao**\n\nThe Earth is a living system, and the water cycle moves water through the air, the seas and the ground.\n\n### The Core Mechanism\nSunlight heats the water.";
    assert.match(toPaper(byline, { prompt: "a short research paper on the water cycle by Maya Rao" }), /^<!-- ieee -->\n\n## The Water Cycle\n\n\*\*Maya Rao\*\*\n\n### Abstract\n\nThe Earth is a living system/);
  });

  it("makes headings of labels, takes out front matter and lines across the page, puts the abstract first, and leaves code alone", () => {
    const answer = "---\ntitle: \"Tides\"\nauthor: Sam Lee\n---\n\n**Abstract:** The moon pulls the sea.\n\n## Introduction\n\nTides rise twice a day.\n\n---\n\n## Method\n\n```\n# not a heading\n---\n```\n\nReferences:\n\n1. A tide table.";
    assert.equal(toPaper(answer, { prompt: "a research paper on tides by Sam Lee" }), [
      "<!-- ieee -->", "", "## Tides", "", "**Sam Lee**", "", "### Abstract", "", "The moon pulls the sea.", "",
      "### 1. Introduction", "", "Tides rise twice a day.", "", "### 2. Method", "", "```", "# not a heading", "---", "```", "",
      "### References", "", "1. A tide table."
    ].join("\n"));
    const late = "<!-- ieee -->\n\n## Tides\n\n### 1. Introduction\n\nTides rise.\n\n### Abstract\n\nThe moon pulls the sea.";
    assert.match(toPaper(late), /\*\*Your Name\*\*\n\n### Abstract\n\nThe moon pulls the sea\.\n\n### 1\. Introduction/);
    // No title at all: the ask's topic.
    assert.match(toPaper("Tides rise twice a day, pulled by the moon and, less, by the sun. They shape coasts and the life on them.", { prompt: "Write a research paper about ocean tides." }), /^<!-- ieee -->\n\n## Ocean tides\n\n\*\*Your Name\*\*\n\n### Abstract\n\nTides rise/);
  });

  it("keeps the mark on a paper edited or written in part, and adds none to a note", () => {
    assert.equal(toPaper("## Bees\n\nBetter words.", { whole: false, original: PAPER }), PAPER_MARK + "\n\n## Bees\n\nBetter words.");
    assert.equal(toPaper(PAPER, { whole: false, original: PAPER }), PAPER);
    assert.equal(toPaper("## Bees\n\nBetter words.", { whole: false, original: "## Bees\n\nWords." }), "## Bees\n\nBetter words.");
  });
});

describe("slides a small model wrote as one", () => {
  it("makes a slide of each part of a slide that holds the whole outline", () => {
    const outline = "# The Water Cycle\n\n---\n\n## How it works\n\n1. Evaporation\n   - The sun heats the sea\n   - Vapor rises\n2. Condensation\n   - Vapor cools into clouds\n3. Precipitation:\n   - Rain and snow fall";
    assert.deepEqual(toSlides(outline).split("\n\n---\n\n"), ["# The Water Cycle", "## How it works", "## Evaporation\n\n- The sun heats the sea\n- Vapor rises", "## Condensation\n\n- Vapor cools into clouds", "## Precipitation\n\n- Rain and snow fall"]);
    const parts = "# Water\n\n---\n\n## Key Processes Explained\n\n### 1. Evaporation\n- Sun heats the sea.\n- Vapor rises.\n\n### 2. Condensation\n- Vapor cools.\n- Clouds form.\n\n### 3. Precipitation\n- Rain falls.\n- Snow falls.\n\n<!-- Speaker notes: The four stages. -->";
    assert.deepEqual(toSlides(parts).split("\n\n---\n\n").map((slide) => slide.split("\n")[0]), ["# Water", "## Key Processes Explained", "## Evaporation", "## Condensation", "## Precipitation"]);
    // A short slide with headings, a list with a point that has nothing under
    // it, and a deck edited in part stay as they are.
    const short = "# Talk\n\n---\n\n## Pros and cons\n\n### Pros\n\n- Fast\n\n### Cons\n\n- Loud";
    assert.equal(toSlides(short), short);
    const list = "# Talk\n\n---\n\n## Plan\n\n1. Start\n   - Early\n2. Finish";
    assert.equal(toSlides(list), list);
    assert.equal(toSlides(outline, { whole: false, original: outline }), outline);
  });

  it("drops slides written over again, as a 0.8B model in a loop wrote five of them twice", () => {
    const run = "## Subduction Zones\n\n- One plate goes under another\n\n---\n\n## How Volcanoes Form\n\n---\n\n## The Role of Lava\n\n- Magma cools into rock";
    const looped = "# Volcanoes\n\n---\n\n" + run + "\n\n---\n\n" + run + "\n\n---\n\n" + run + "\n\n---\n\n## Questions?";
    assert.equal(toSlides(looped), "# Volcanoes\n\n---\n\n" + run + "\n\n---\n\n## Questions?");
    // Part of a deck keeps what it has.
    assert.equal(toSlides(run + "\n\n---\n\n" + run, { whole: false, original: run + "\n\n---\n\n" + run }), run + "\n\n---\n\n" + run);
  });

  it("gives the talk's title a slide of its own, as the 0.8B wrote it with the first slide", () => {
    // The start of what the 0.8B wrote on the phone for "slides on the water cycle".
    const written = "# The Water Cycle\n\n## What is Water?\n\n*   The planet's most abundant liquid\n*   A vital component of life\n\n---\n\n## How Water Moves\n\n*   Evaporation: Heat turns water into vapor";
    assert.deepEqual(toSlides(written).split("\n\n---\n\n").map((slide) => slide.split("\n")[0]), ["# The Water Cycle", "## What is Water?", "## How Water Moves"]);
    // A line under the title and a ## subtitle with nothing under it stay with it.
    const subtitle = "# Water\n\nA short tour\n\n## For class five\n\n---\n\n## Rain\n\n- It falls";
    assert.equal(toSlides(subtitle), subtitle);
    // A first slide the note had that way stays so, and so does part of a deck.
    const own = "# Water\n\n## Plan\n\n- Rain\n\n---\n\n## End";
    assert.equal(toSlides(own, { original: own }), own);
    assert.equal(toSlides(written, { whole: false, original: written }), written);
  });

  it("puts notes under a heading of their own on the slide before", () => {
    const answer = "# The Heart\n\n---\n\n## Heart Function\n\n- It pumps blood\n\n---\n\n## Speaker notes:\n\n<!-- Speaker notes: An overview of the heart. -->\n\n---\n\n## Thank you\n\nQuestions?";
    assert.equal(toSlides(answer), "# The Heart\n\n---\n\n## Heart Function\n\n- It pumps blood\n\n<!-- Speaker notes: An overview of the heart. -->\n\n---\n\n## Thank you\n\nQuestions?");
  });
});

describe("the date the model was told", () => {
  const TODAY = "Today is Friday 2026-12-04. The days after it: Sat 2026-12-05, Sun 2026-12-06, Mon 2026-12-07, Tue 2026-12-08, Wed 2026-12-09, Thu 2026-12-10.";

  it("never goes into the note, as a 0.8B model copied it into a deck", () => {
    // The end of what the 0.8B wrote for "make slides about how volcanoes form".
    const written = "# How Volcanoes Form\n\n## The Building Blocks\n\n- Magma rises from deep below\n\n---\n\n## Daily Patterns of Activity\n\n" + TODAY;
    const deck = toSlides(withoutChatter(written)).trim();
    assert.doesNotMatch(deck, /Today is|days after it/);
    assert.match(deck, /## Daily Patterns of Activity$/);
    assert.equal(withoutChatter("# Bees\n\n" + TODAY + "\n\nBees make honey."), "# Bees\n\nBees make honey.");
    assert.equal(withoutChatter("- " + TODAY), "");
  });

  it("stays where the note had it, and in other words", () => {
    assert.equal(withoutChatter("# Diary\n\n" + TODAY, { original: TODAY }), "# Diary\n\n" + TODAY);
    assert.equal(withoutChatter("Today is Friday 2026-12-04. We went to the river."), "Today is Friday 2026-12-04. We went to the river.");
  });
});

describe("a template just as it was put in", () => {
  it("is written anew in its own kind, never kept around what the model wrote", () => {
    assert.equal(isUntouchedTemplate(SLIDES_TEMPLATE), true);
    for (const template of TEMPLATES) assert.equal(isUntouchedTemplate("\n" + template.content.replace(/\n/g, "\r\n") + "\n"), true, template.name);
    assert.equal(isUntouchedTemplate(SLIDES_TEMPLATE.replace("Point 1", "Bees")), false);
    assert.equal(isUntouchedTemplate(""), false);
    assert.equal(isUntouchedTemplate(NOTE), false);
    // The template's kind: slides from the slides template, a paper from the paper one.
    assert.equal(formatFor("the water cycle", SLIDES_TEMPLATE, "new"), "slides");
    assert.equal(formatFor("how bees make honey", TEMPLATES.find((template) => template.content.startsWith(PAPER_MARK)).content, "new"), "paper");
  });
});

describe("the editor", () => {
  it("writes a paper as the preview lays it out, and shows it as pages", async () => {
    const generator = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.match(generator, /const fresh = isUntouchedTemplate\(source\) && !prompts\.every\(isQuestion\);\n\s+const mode = modeFor\(prompts, fresh \? "" : source\);/);
    assert.match(generator, /const makeOver = scope\?\.kind === "note" && makesOver\(asks, source, mode\);/);
    assert.match(generator, /buildMessages\(mode, prompt, fitted \? fitted\.text : source, memText, \{ format, parts: fitted\?\.cut === true, makeOver \}\)/);
    assert.match(generator, /if \(format === "paper" && mode !== "question" && scope\?\.kind !== "heading"\) \{\n(?:\s+\/\/.*\n)+\s+output = toPaper\(scope \? withoutChatter\(output, \{ original: part \}\) : output, \{ whole: !scope \|\| makeOver, original: part, prompt \}\)\.trim\(\);/);
    assert.match(generator, /keepTail: !makeOver && !asksForLess\(prompt\)/);
    assert.match(generator, /else if \(record\.applied && hasPaperMark\(markdownInput\.value\) && \(fresh \|\| !hasPaperMark\(source\)\)\) document\.dispatchEvent\(new CustomEvent\("p2pmd:became-paper"\)\);/);
    const toolbar = await readFile(new URL("../toolbar.js", import.meta.url), "utf8");
    assert.match(toolbar, /document\.addEventListener\("p2pmd:became-paper", \(\) => setLatexMode\(true\)\);/);
    const p2p = await readFile(new URL("../p2p.js", import.meta.url), "utf8");
    assert.match(p2p, /const template = SLIDES_TEMPLATE;/);
  });
});
