// Local AI reads what a prompt asks for and what a model streams back.
// A question about the note was taken as an edit whenever it named a list or
// a title, and the answer replaced the note.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { chooseMode, modeFor, READ_VERBS, CHANGE_WORDS, stripThink, countWords, failedText, deltaParts, errorText, needsSettings, withoutChatter, buildMessages, noteForQuestion, noteRoom, NOTE_ANSWER_TOKENS, NOTE_TOO_LONG } from "../ai-text.js";

describe("what a prompt asks for", () => {
  it("writes a new note into an empty one", () => {
    assert.equal(chooseMode("What is a cheat sheet?", ""), "new");
    assert.equal(chooseMode("Write a README", "  \n"), "new");
  });

  it("edits the note when told to", () => {
    assert.equal(chooseMode("Add a table of contents", "# Notes"), "edit");
    assert.equal(chooseMode("Can you add a table?", "# Notes"), "edit");
    assert.equal(chooseMode("Do a table of contents", "# Notes"), "edit");
  });

  it("answers a question in the panel, even one that names a list or a title", () => {
    for (const prompt of [
      "What is the title?",
      "How many items are in the list?",
      "Is there a typo in the table?",
      "why is the intro so long",
      "What's in the table? Keep it brief.",
    ]) {
      assert.equal(chooseMode(prompt, "# Notes\n\n- one"), "question", prompt);
    }
    assert.equal(chooseMode("Thanks!", "# Notes"), "question");
  });

  // "Summarize this note in two sentences." replaced a 1,200 character note
  // with its summary. The note changes only when a change to it is asked for.
  const note = "# Bees\n\nBees pollinate a third of what we eat.\n\n## Threats\n\n- Pesticides\n- Habitat loss";

  it("answers an ask that only reads the note in the panel: summarize, explain, list, count, find", () => {
    for (const prompt of [
      "Summarize this note in two sentences.", "summarise it", "Please summarize this", "Summary of the threats section",
      "tl;dr", "Sum up the note", "Recap this for me", "Can you explain the second paragraph?", "Explain the second paragraph",
      "List the people it names", "Count the words in each section", "Find the link to the docs", "Describe the tone of this note",
      "Give me three title ideas", "Outline this note", "Check the spelling", "Show me the dates", "Tell me what is missing",
      "Review this note", "Compare the two sections", "Name the main threats", "Which heading is longest",
    ]) {
      assert.equal(chooseMode(prompt, note), "question", prompt);
      assert.equal(modeFor([prompt], note), "question", prompt);
    }
  });

  it("changes the note when a change to it is asked for: rewrite, shorten, fix, translate, continue, add, slides, replace", () => {
    for (const prompt of [
      "Rewrite this in a formal tone", "Shorten this note", "Make it shorter", "Condense it to five bullets", "Fix the spelling",
      "Please fix the typos", "Translate this to Spanish", "Translate the first section into French", "Continue writing",
      "Add a table of contents", "Can you add a table?", "Make slides from this note", "Turn this into a checklist",
      "Number the headings", "Put the dates in a table", "Replace the note with a summary", "Expand the threats section",
    ]) {
      assert.equal(chooseMode(prompt, note), "edit", prompt);
    }
  });

  it("takes an ask that says where in the note the result goes as a change, whatever it starts with", () => {
    for (const prompt of [
      "Summarize this and put it at the top", "Summarize this note and add the summary to the end", "Write a summary at the top",
      "tl;dr at the top", "Explain the second paragraph and add it below it", "List the action items at the end of the note",
      "Find the dates and put them in the note", "Summarize it and replace the note",
    ]) {
      assert.equal(chooseMode(prompt, note), "edit", prompt);
    }
    // A question stays one, wherever it points.
    assert.equal(chooseMode("What is at the top of the note?", note), "question");
    assert.equal(chooseMode("Is the summary at the end of the note?", note), "question");
  });

  // "Call this note ABC" was answered in the panel, with Insert into note
  // putting ABC in as one more line.
  it("gives the note a title when one is given it, though name and title read", () => {
    for (const prompt of ["call this note ABC", "Title it ABC", "set the title to ABC", "The title should be ABC", "Please name it Porto plan", 'change the title of doc to "ABC"']) {
      assert.equal(chooseMode(prompt, note), "edit", prompt);
    }
    for (const prompt of ["name the people in this note", "Name the note's main topic", "What is the title?", "set a reminder"]) {
      assert.equal(chooseMode(prompt, note), "question", prompt);
    }
  });

  it("sent together, one change among asks makes the run a change", () => {
    assert.equal(modeFor(["Summarize this", "List the threats"], note), "question");
    assert.equal(modeFor(["Summarize this", "Fix the spelling"], note), "edit");
    assert.equal(modeFor(["Summarize this"], ""), "new");
  });

  it("keeps the two word lists apart: no word both reads and changes", () => {
    for (const word of READ_VERBS) assert.equal(CHANGE_WORDS.includes(word), false, word);
    for (const word of ["summarize", "explain", "list", "count", "find"]) assert.ok(READ_VERBS.includes(word), word);
    for (const word of ["rewrite", "shorten", "fix", "translate", "continue", "add", "replace", "make"]) assert.ok(CHANGE_WORDS.includes(word), word);
  });
});

describe("a streamed answer", () => {
  it("leaves out a model's thinking", () => {
    assert.equal(stripThink("<think>\nhmm\n</think>\n\nThe answer."), "The answer.");
    assert.equal(stripThink("<think>still going"), "");
    assert.equal(stripThink("No thinking here."), "No thinking here.");
    assert.equal(stripThink("Text with <think>inside</think> it"), "Text with <think>inside</think> it");
  });

  // DeepSeek R1 and its distills think in a block their prompt opened: the
  // thinking comes with no opening tag, only "</think>" where it ends.
  it("leaves out thinking that has no opening tag", () => {
    const thought = "Alright, the user wants a note about bees.\nI will write three short lines. That should do it.\n";
    const note = "# Bees\n\nBees make honey.";
    assert.equal(stripThink(`${thought}</think>\n\n${note}`), note);
    assert.equal(stripThink(`\n${thought}\n</think>${note}`), note);
    // The block closed at once, then the model thought on and closed again.
    assert.equal(stripThink(`\n</think>\n\n${thought}</think>\n\n${note}`), note);
    assert.equal(stripThink(`<think>one</think>two\n</think>${note}`), note);
    // A closing tag left over at the start.
    assert.equal(stripThink(`</think>\n\n${note}`), note);
    // While it streams: the tag has come, the note has not. What was
    // written so far stays until the note starts.
    assert.equal(stripThink(`${thought}</think>`), thought);
    assert.equal(stripThink(`${thought}</think>\n\n#`), "#");
  });

  it("keeps a tag that is part of the note: in code, or only named", () => {
    for (const text of [
      "Close the block with `</think>` and go on.",
      "The model writes:\n\n```\n<think>\nplan\n</think>\nanswer\n```\n\nand that is all.",
      "~~~\nstray </think> here\n~~~\ndone",
      "DeepSeek R1 thinks between <think> and </think> tags.",
      "Its thinking ends with </think> and the answer follows.",
      "Here:\n```js\nconst tag = \"</think>\"",
    ]) assert.equal(stripThink(text), text);
  });

  it("takes the words from content and keeps reasoning apart", () => {
    assert.deepEqual(deltaParts("plain"), { text: "plain", reasoning: "" });
    assert.deepEqual(deltaParts({ content: "a", reasoning_content: "b" }), { text: "a", reasoning: "b" });
    assert.deepEqual(deltaParts({ reasoning: "c" }), { text: "", reasoning: "c" });
    assert.deepEqual(deltaParts(null), { text: "", reasoning: "" });
    assert.equal(countWords("  one two\nthree  "), 3);
    assert.equal(countWords(""), 0);
  });
});

describe("an error from the model", () => {
  it("reads without Electron's wrapping", () => {
    assert.equal(errorText(new Error("Error invoking remote method 'llm-chat-stream': Error: LLM API is disabled")), "LLM API is disabled");
    assert.equal(errorText(new Error("Error invoking remote method 'llm-iterate-next': TypeError: fetch failed")), "Could not reach the model. Check that it is running.");
    assert.equal(errorText(new Error("terminated")), "The answer was cut off. Try again.");
    assert.equal(errorText(new Error("Unable to generate chat stream: out of memory")), "Model error: out of memory");
    assert.equal(errorText(new Error("Error invoking remote method 'llm-iterate-next': Error: The request took too long")), "The model took too long. The device running it may be busy or slow.");
    assert.equal(errorText(new Error("llama.cpp stopped while answering: 24.23 I srv operator(): cleaning up before exit...")), "The model stopped while it was writing.");
    // A server error that quotes the request shows its first line, short.
    const quoted = errorText(new Error("Model error: parse error at line 1\nYou write the document the user asks for. My dog is called Biscuit"));
    assert.equal(quoted, "Model error: parse error at line 1");
    assert.equal(errorText(new Error("x".repeat(5000))).length, 300);
  });

  it("points to the AI settings when they are the fix", () => {
    assert.ok(needsSettings("No model yet. Choose one in Settings > AI / LLMs."));
    assert.ok(needsSettings("LLM API is disabled"));
    assert.ok(needsSettings("Could not reach the model. Check that it is running."));
    assert.ok(!needsSettings("Model error: out of memory"));
  });

  // An edit that failed said only why, and left the person to look for what
  // of it went in: nothing of an edit goes in before all of it is written.
  it("says an edit left the note as it was", () => {
    assert.equal(failedText("The device running this model left, and no other device could carry the answer on. Try again when it is back.", "edit"), "The device running this model left, and no other device could carry the answer on. Try again when it is back. The note was not changed.");
    assert.equal(failedText("Model error: out of memory", "edit"), "Model error: out of memory. The note was not changed.");
    assert.equal(failedText("Model error: out of memory", "question"), "Model error: out of memory");
    assert.equal(failedText("Model error: out of memory", "new"), "Model error: out of memory");
  });
});

// An edit goes into the note once all of it is written: a slow one showed
// "Editing the note…" and nothing else for minutes. Then it showed the words
// written, and one emoji put in read as "Editing the note… 500 words": how
// far it has come is a share of the part now (ai-edit.js editProgress).
describe("an edit while it is written", () => {
  it("is what the Local AI status says while an edit is written, and gone once it goes in", async () => {
    const source = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.match(source, /\} else if \(mode === "edit"\) \{[^}]*const now = editProgress\(text, part\);\n\s+if \(now !== written\) \{\n\s+written = now;\n\s+current\.showWorking\(\);/);
    assert.doesNotMatch(source, /writtenSoFar/);
    assert.match(source, /current\.status = `\$\{notice\}\$\{wait \|\| verb\}…\$\{!wait && written \? " " \+ written : ""\}/);
    assert.match(source, /verb = `Putting the changes in \$\{scope\.label\}`;\n\s+written = "";/);
    assert.match(source, /showError\(failedText\(message, mode\)\);/);
  });
});

describe("the Local AI panel", () => {
  it("puts what a model says in as text, and opens the logs only from Logs", async () => {
    const source = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|outerHTML/);
    assert.equal(source.match(/aiLogDialog\.showModal\(\)/g).length, 1);
    assert.doesNotMatch(source, /\balert\(/);
  });
});

// "create an invoice template" gave a note that began "Here's a professional
// invoice template..." and ended "Let me know if you'd like any changes!".
describe("what a model says around a document", () => {
  it("leaves out a lead-in, the rule under it, and a sign-off with its rule", () => {
    const answer = [
      "Sure! Here's a professional invoice template you can customize:",
      "",
      "---",
      "",
      "# INVOICE",
      "",
      "**Invoice #:** 001",
      "",
      "| Item | Cost |",
      "| --- | --- |",
      "| Design | 100 |",
      "",
      "**Notes:** Payment is due within 30 days.",
      "",
      "---",
      "",
      "**Note:** Replace the bracketed placeholders with your own details.",
      "",
      "Let me know if you'd like any changes!",
    ].join("\n");
    assert.equal(withoutChatter(answer), "# INVOICE\n\n**Invoice #:** 001\n\n| Item | Cost |\n| --- | --- |\n| Design | 100 |\n\n**Notes:** Payment is due within 30 days.");
  });

  it("leaves out a closing line about the document itself", () => {
    // Seen from Qwen3.5 0.8B on the desktop for "create an invoice template".
    assert.equal(withoutChatter("# Invoice\n\n- **Total**: [Insert Total]\n\n---\n*This template can be customized to match specific company policies and industry standards.*"), "# Invoice\n\n- **Total**: [Insert Total]");
    assert.equal(withoutChatter("# Invoice\n\n*Thank you for your business!*"), "# Invoice\n\n*Thank you for your business!*");
  });

  it("takes a document out of a ```markdown fence, and leaves code alone", () => {
    assert.equal(withoutChatter("Here is the template:\n\n```markdown\n# Invoice\n\n- Item\n```\n\nFeel free to customize this template."), "# Invoice\n\n- Item");
    assert.equal(withoutChatter("```md\n# Plan\n```"), "# Plan");
    assert.equal(withoutChatter("```\n# Title\n\n- one\n```"), "# Title\n\n- one");
    assert.equal(withoutChatter("```bash\n# install\nnpm i\n```"), "```bash\n# install\nnpm i\n```");
    assert.equal(withoutChatter("```\n# install\nnpm i\n```"), "```\n# install\nnpm i\n```");
    // Cut off before its end: the fence still goes.
    assert.equal(withoutChatter("```markdown\n# Plan\n- a"), "# Plan\n- a");
  });

  it("knows the usual ways a model hands a document over", () => {
    for (const lead of [
      "Here is the updated section:",
      "Here's your packing list for the hike.",
      "Certainly, here is a meeting agenda.",
      "Of course!",
      "I've created a simple budget table for you.",
      "I'll write a short cover letter for you.",
      "Below is a draft you can use:",
      "This is your invoice template:",
      "**Here's the revised version:**",
      // Seen from Qwen3.5 2B on a phone for "create an invoice template".
      "You can copy and paste the code below into a text editor, save it as an `.html` file, or use it as a guide.",
      "This is a responsive, modern template that looks good in most web browsers.",
      "Simply copy the template below.",
    ]) {
      assert.equal(withoutChatter(`${lead}\n\n# Doc\n\nText`), "# Doc\n\nText", lead);
    }
  });

  it("keeps what is the document's own", () => {
    // A letter that asks for questions, a poem, a word like "Great" in a title.
    assert.equal(withoutChatter("Dear Sam,\n\nThe heater is broken.\n\nLet me know if you have any questions."), "Dear Sam,\n\nThe heater is broken.\n\nLet me know if you have any questions.");
    assert.equal(withoutChatter("Here's to the crazy ones.\nThe misfits."), "Here's to the crazy ones.\nThe misfits.");
    assert.equal(withoutChatter("Great Barrier Reef trip\n\n- Snorkel"), "Great Barrier Reef trip\n\n- Snorkel");
    assert.equal(withoutChatter("# Notes\n\nGood luck!"), "# Notes\n\nGood luck!");
    assert.equal(withoutChatter("Just add water and stir.\n\nServe hot."), "Just add water and stir.\n\nServe hot.");
    assert.equal(withoutChatter("This is a list of my goals.\n\n- Run"), "This is a list of my goals.\n\n- Run");
    // A line the model was given to change is the person's, whatever it says.
    assert.equal(withoutChatter("I will arrive Monday.\n\nLet me know if you need anything else.", { original: "I will arrive Friday.\n\nLet me know if you need anything else." }), "I will arrive Monday.\n\nLet me know if you need anything else.");
  });

  it("holds a first line back while it streams, until it shows what it is", () => {
    assert.equal(withoutChatter("Here's a profess", { final: false }), "");
    assert.equal(withoutChatter("Here's a professional invoice:\n\n# Inv", { final: false }), "# Inv");
    assert.equal(withoutChatter("# Invo", { final: false }), "# Invo");
    assert.equal(withoutChatter("```markdown\n# Invo", { final: false }), "# Invo");
    assert.equal(withoutChatter("Milk\nEggs", { final: false }), "Milk\nEggs");
  });

  it("is asked for less of in the first place", () => {
    const [system] = buildMessages("new", "create an invoice template", "");
    assert.match(system.content, /Return ONLY the document itself/);
    assert.match(system.content, /no introduction before it, no notes or offers after it, and no code fence around it/);
  });

  it("is used on what goes into the note, as it comes and at the end", async () => {
    const source = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.match(source, /if \(mode === "new"\) text = withoutChatter\(text, \{ final: false \}\);/);
    assert.match(source, /if \(mode === "new"\) output = withoutChatter\(output\)\.trim\(\);/);
  });
});

// A note of 5,300 words, and a question about its last line: "This chat is
// more than the model can read at once. Start a new chat, or send fewer or
// shorter files." The whole note went with every question.
describe("a question about a long note", () => {
  const section = (name, n) => `## ${name}, part ${n}\n\n` + Array.from({ length: 4 }, (_, i) => `The ${name.toLowerCase()} of part ${n} has paragraph ${i + 1}. `.repeat(12).trim()).join("\n\n");
  const long = ["# A long field guide", "Notes from a year of walks.", ...Array.from({ length: 30 }, (_, i) => section(["Rivers", "Mountains", "Forests"][i % 3], i + 1)), "## The one fact that matters", "The ferry to Skerry Island leaves at 7:40 every morning from pier nine."].join("\n\n");

  it("leaves room for the note: what the model reads, less a short answer", () => {
    assert.equal(noteRoom(8192), (8192 - NOTE_ANSWER_TOKENS - 700) * 3);
    assert.equal(noteRoom(undefined), noteRoom(8192));
    assert.ok(noteRoom(32768) > noteRoom(8192));
    // What else goes with the question takes from it, never below a floor.
    assert.equal(noteRoom(8192, { used: 1000 }), noteRoom(8192) - 1000);
    assert.equal(noteRoom(512), 2000);
  });

  it("sends a note that fits whole, as before", () => {
    assert.deepEqual(noteForQuestion("What is this?", "# Trip\n\nFour nights in Lisbon.", noteRoom(8192)), { text: "# Trip\n\nFour nights in Lisbon.", cut: false });
    const [, user] = buildMessages("question", "What is this?", "# Trip", "");
    assert.equal(user.content, "Question: What is this?\n\nDocument for context:\n# Trip");
  });

  it("sends the parts of a long note that bear on the question, under its opening lines", () => {
    const room = noteRoom(8192);
    assert.ok(long.length > room * 1.5);
    const fit = noteForQuestion("When does the ferry to Skerry Island leave, and from which pier?", long, room);
    assert.equal(fit.cut, true);
    assert.ok(fit.text.length <= room + 200);
    assert.ok(fit.text.startsWith("# A long field guide\n\nNotes from a year of walks."));
    assert.ok(fit.text.endsWith("## The one fact that matters\n\nThe ferry to Skerry Island leaves at 7:40 every morning from pier nine."));
    assert.ok(fit.text.includes("[…]"));
    // A section's heading counts for what stands under it, and comes with it.
    const rivers = noteForQuestion("What does it say about rivers?", long, room);
    assert.match(rivers.text, /## Rivers, part 1\n\nThe rivers of part 1 has paragraph 1\./);
    assert.doesNotMatch(rivers.text, /## Mountains/);
    assert.ok(rivers.text.length <= room + 200);
  });

  it("with nothing that shares a word with the question, sends the start and the end", () => {
    const fit = noteForQuestion("zzz qqq", long, noteRoom(8192));
    assert.equal(fit.cut, true);
    assert.ok(fit.text.startsWith("# A long field guide"));
    assert.ok(fit.text.includes("pier nine"));
    assert.ok(fit.text.length <= noteRoom(8192) + 200);
    // One paragraph longer than everything is cut, never sent whole.
    const wall = noteForQuestion("anything", "word ".repeat(20000), 3000);
    assert.equal(wall.cut, true);
    assert.ok(wall.text.length <= 3300);
  });

  it("tells the model it has parts of the note, and to say so when they lack the answer", () => {
    const [system, user] = buildMessages("question", "When does the ferry leave?", "## The one fact\n\nAt 7:40.", "", { parts: true });
    assert.match(system.content, /The document is long: you get the parts of it that match the question/);
    assert.match(system.content, /If they do not have the answer, say so\./);
    assert.equal(user.content, "Question: When does the ferry leave?\n\nParts of the document:\n## The one fact\n\nAt 7:40.");
  });

  it("says a note is too long in a note's words, not a chat's", () => {
    assert.equal(errorText(new Error("Error invoking remote method 'llm-chat-stream': Error: This chat is more than the model can read at once. Start a new chat, or send fewer or shorter files.")), NOTE_TOO_LONG);
    assert.equal(NOTE_TOO_LONG, "This note is more than the model can read at once. Select the part to change, then ask again.");
  });

  it("is what the page does for a question, with a shorter answer and a line that says so", async () => {
    const page = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.ok(page.includes("fitted = noteForQuestion(prompt, source, noteRoom(contextTokens, { used: memText.length }));"));
    assert.ok(page.includes("buildMessages(mode, prompt, fitted ? fitted.text : source, memText, { format, parts: fitted?.cut === true, makeOver });"));
    assert.ok(page.includes("maxTokens: partOnly ? editTokens(part) : fitted?.cut ? NOTE_ANSWER_TOKENS : 4096 };"));
    assert.ok(page.includes("so it read the parts that match your question. The note was not changed."));
  });
});
