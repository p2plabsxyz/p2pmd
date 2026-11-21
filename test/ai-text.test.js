// Create with AI reads what a prompt asks for and what a model streams back.
// A question about the note was taken as an edit whenever it named a list or
// a title, and the answer replaced the note.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { chooseMode, stripThink, countWords, deltaParts, errorText, needsSettings } from "../ai-text.js";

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

describe("the Create with AI panel", () => {
  it("puts what a model says in as text, and opens the logs only from Logs", async () => {
    const source = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|outerHTML/);
    assert.equal(source.match(/aiLogDialog\.showModal\(\)/g).length, 1);
    assert.doesNotMatch(source, /\balert\(/);
  });
});
