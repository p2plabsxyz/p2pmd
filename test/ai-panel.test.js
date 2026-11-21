// The Create with AI panel: the grip that makes the prompt taller sits in
// the box's bottom right corner, the panel's scroll boxes show no bar, it
// drops down once the steps are done, and it can say AI memory has news.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const generator = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");

// One rule's declarations, by its selector.
function rule(selector) {
  const start = css.indexOf(`\n${selector} {`);
  assert.ok(start !== -1, `${selector} is styled`);
  return css.slice(start, css.indexOf("}", start));
}

describe("the prompt box", () => {
  // It was the prompt that grew, so its grip sat at the prompt's own corner:
  // halfway down the box's side, above the model menu.
  it("grows as one box, its grip in the bottom right corner", () => {
    assert.match(rule(".ai-prompt"), /resize: vertical;/);
    assert.match(rule(".ai-prompt"), /overflow: hidden;/);
    assert.match(rule("#aiPromptBox"), /resize: none;/);
    assert.match(rule("#aiPromptBox"), /flex: 1 1 auto;/);
  });
});

describe("the panel's scroll boxes", () => {
  it("scroll without a bar", () => {
    assert.match(css, /#ai-container,\n#ai-container \*,\n\.ai-dialog,\n\.ai-dialog \* \{\n  scrollbar-width: none;\n\}/);
    assert.match(css, /#ai-container::-webkit-scrollbar,\n#ai-container \*::-webkit-scrollbar,[\s\S]*?\{\n  display: none;\n\}/);
  });
});

describe("the panel once a run is done", () => {
  // It dropped down by itself for a while, and people lost the status, Undo
  // and Retry they were about to use.
  it("stays open: only Create with AI closes it", () => {
    assert.doesNotMatch(generator, /dropPanel|collapseAfter|classList\.add\("closing"\)/);
    assert.doesNotMatch(css, /#ai-container\.closing|ai-drop/);
    const hides = generator.match(/aiContainer\.classList\.(?:toggle|add)\("hidden"[^)]*\)/g) || [];
    assert.deepEqual(hides, ['aiContainer.classList.toggle("hidden", !open)']);
  });
});

describe("the settings icon", () => {
  it("opens Settings > AI / LLMs from the panel, in a new tab", () => {
    const link = /<a id="ai-settings"[^>]*>/.exec(html)?.[0];
    assert.ok(link, "the link is in the panel");
    assert.match(link, /href="peersky:\/\/settings\/llm"/);
    assert.match(link, /target="_blank"/);
    assert.match(link, /aria-label="AI \/ LLM settings"/);
    assert.ok(html.indexOf('id="ai-settings"') > html.indexOf('id="ai-container"'));
    assert.match(css, /\.ai-settings::before \{[^}]*gear/);
  });
});

describe("an edit", () => {
  it("goes into the note change by change, with the AI's caret shown, and never streams the note again", async () => {
    // Only a new note streams into the note.
    assert.match(generator, /const live = mode === "new";/);
    assert.match(generator, /setAiCursor\(place\.start\);\n\s+await sleep\(pause\);/);
    assert.match(generator, /applyAt\(now\.start, now\.end, hunk\.after\);/);
    const overlay = await readFile(new URL("../cursorOverlay.js", import.meta.url), "utf8");
    assert.match(overlay, /export function setAiCursor\(offset\)/);
    assert.match(overlay, /name: "AI"/);
  });

  it("sends the part alone to the model, with room for the part and not a whole note", () => {
    assert.match(generator, /editMessages\(prompt, part, memText,/);
    assert.match(generator, /maxTokens: partOnly \? editTokens\(part\) : 4096/);
    // The recent chats do not go with an edit: a small model wrote them into the note.
    assert.match(generator, /const memText = \(scope \? "" : memory\?\.text \|\| ""\) \+ \(news \? newsContext\(news\) : ""\);/);
  });
});

describe("a run stopped by a reload", () => {
  it("shows as a status and below the prompt, never as words in the note", () => {
    // What stopped it is said in the status; the note is touched by nothing.
    const shown = generator.slice(generator.indexOf("function showStopped("), generator.indexOf("function retryStopped("));
    assert.match(shown, /setStatus\(`\$\{stoppedText\(stoppedJob\)\} The note was not changed\.`\);/);
    assert.match(shown, /showAnswer\(stoppedJob\.partial, "Not in the note"\)/);
    assert.doesNotMatch(shown, /markdownInput\.value\s*=|replaceNote|editNote|applyAt/);
  });
});

describe("news in AI memory", () => {
  it("has a quiet place in the panel, with Update and Dismiss", () => {
    assert.match(html, /<div id="ai-suggest" class="ai-suggest hidden" role="status">/);
    assert.match(html, /<button id="ai-suggest-update"[^>]*>Update<\/button>/);
    assert.match(html, /<button id="ai-suggest-dismiss"[^>]*>Dismiss<\/button>/);
  });
});

describe("a model that repeats itself", () => {
  it("is stopped as it streams, cut back, and said plainly with Retry", () => {
    assert.match(generator, /loop = findLoop\(stripThink\(content\)\);\n\s+if \(loop\) \{\n\s+controller\.abort\(\);/);
    assert.match(generator, /output = loop \? loop\.kept : stripThink\(content\)\.trim\(\);/);
    assert.match(generator, /store\?\.end\(jobId, "loop", \{ partial: output \}\);/);
    assert.match(generator, /setStatus\(mode === "question" \? LOOP_STOPPED : `\$\{LOOP_STOPPED\} The note was not changed\.`, "error"\);\n\s+offerRetry\(\);/);
  });
});
