// Local AI reads what a prompt asks for and what a model streams back.
// A question about the note was taken as an edit whenever it named a list or
// a title, and the answer replaced the note.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { chooseMode, stripThink, countWords, deltaParts, errorText, needsSettings, withoutChatter, buildMessages } from "../ai-text.js";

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
  });

  it("points to the AI settings when they are the fix", () => {
    assert.ok(needsSettings("No model yet. Choose one in Settings > AI / LLMs."));
    assert.ok(needsSettings("LLM API is disabled"));
    assert.ok(needsSettings("Could not reach the model. Check that it is running."));
    assert.ok(!needsSettings("Model error: out of memory"));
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
