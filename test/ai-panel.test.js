// The Local AI panel: the grip that makes the prompt taller sits in
// the box's bottom right corner, the panel's scroll boxes show no bar, it
// drops down once the steps are done, and it can say AI memory has news.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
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

  // It came with an example prompt in it, and Generate on a note with
  // text in it sent that example and changed the note.
  it("starts empty, with words that show only as a placeholder", () => {
    const box = /<textarea id="aiPromptBox"[^>]*\splaceholder="([^"]+)"[^>]*>([^<]*)<\/textarea\s*>/.exec(html);
    assert.ok(box, "the prompt box is there");
    assert.ok(box[1].trim());
    assert.equal(box[2], "");
  });

  // Enter made a new line, and only Ctrl/Cmd+Enter sent (ai-run.js
  // sendsPrompt): in AI Chat, Enter sends.
  it("sends on Enter, and the buttons say so", () => {
    assert.match(generator, /aiPromptBox\.addEventListener\(["']keydown["'], \(event\) => \{\s+if \(!sendsPrompt\(event\)\) return;/);
    assert.match(generator, /const GENERATE_TITLE = ["']Generate \(Enter\)["'];/);
    assert.match(html, /id="generateButton"[^>]*title="Generate \(Enter\)"/);
    assert.match(html, /id="sendPromptButton"[^>]*title="Send this prompt too \(Enter\)"/);
    assert.doesNotMatch(generator + html, /Ctrl\/Cmd\+Enter/);
  });
});

describe("the panel's scroll boxes", () => {
  it("scroll without a bar", () => {
    assert.match(css, /#ai-container,\n#ai-container \*,\n\.ai-dialog,\n\.ai-dialog \* \{\n  scrollbar-width: none;\n\}/);
    assert.match(css, /#ai-container::-webkit-scrollbar,\n#ai-container \*::-webkit-scrollbar,[\s\S]*?\{\n  display: none;\n\}/);
  });
});

describe("the panel once a run is done", () => {
  // The input closes once the answer is done. It once dropped down by
  // itself and people lost the status, Undo and Retry they were about to
  // use, so those stay in a notice above the bar for a while.
  const done = generator.slice(generator.indexOf("// ---- Done, and in the note ----"), generator.indexOf("function offerRetry()"));

  function notice({ waiting = [], prompt = "" } = {}) {
    const classes = (hidden) => {
      const set = new Set(hidden ? ["hidden"] : []);
      return { toggle: (name, on) => (on ? set.add(name) : set.delete(name)), add: (name) => set.add(name), remove: (name) => set.delete(name), contains: (name) => set.has(name) };
    };
    const element = (hidden = false) => ({ classList: classes(hidden), textContent: "", listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } });
    const nodes = { "ai-done": element(true), "ai-done-text": element(), "ai-done-undo": element(), "ai-done-retry": element() };
    const calls = [];
    // eslint-disable-next-line no-new-func
    const page = new Function("document", "markdownInput", "aiPromptBox", "aiStatus", "waiting", "setPanelOpen", "retry", "setTimeout", "clearTimeout", `
      let last = null;
      ${done}
      return { closeAfterWrite, hideDone, set undo(fn) { undoLast = fn }, set last(value) { last = value } };
    `)(
      { getElementById: (id) => nodes[id] },
      element(),
      { value: prompt },
      { textContent: "The note is back as it was." },
      waiting,
      (open) => calls.push(["panel", open]),
      () => calls.push(["retry"]),
      () => 1,
      () => {}
    );
    return { page, nodes, calls };
  }

  it("closes once what it wrote is in the note, and says so with Undo and Retry", () => {
    const { page, nodes, calls } = notice();
    page.undo = () => calls.push(["undo"]);
    page.last = {};
    page.closeAfterWrite("Done. Wrote 120 words.");
    assert.deepEqual(calls, [["panel", false]]);
    assert.equal(nodes["ai-done"].classList.contains("hidden"), false);
    assert.equal(nodes["ai-done-text"].textContent, "Done. Wrote 120 words.");
    assert.equal(nodes["ai-done-undo"].classList.contains("hidden"), false);
    assert.equal(nodes["ai-done-retry"].classList.contains("hidden"), false);
    // Undo from the notice takes it back, once, and says so.
    nodes["ai-done-undo"].listeners.click();
    assert.deepEqual(calls.at(-1), ["undo"]);
    assert.equal(nodes["ai-done-text"].textContent, "The note is back as it was.");
    assert.equal(nodes["ai-done-undo"].classList.contains("hidden"), true);
    // Retry opens the panel again and runs it again.
    nodes["ai-done-retry"].listeners.click();
    assert.deepEqual(calls.slice(-2), [["panel", true], ["retry"]]);
    assert.equal(nodes["ai-done"].classList.contains("hidden"), true);
  });

  it("stays open while a prompt is being written or waits its turn", () => {
    for (const state of [{ prompt: "Now add a table" }, { waiting: ["Add a title"] }]) {
      const { page, nodes, calls } = notice(state);
      page.closeAfterWrite("Done. Wrote 120 words.");
      assert.deepEqual(calls, []);
      assert.equal(nodes["ai-done"].classList.contains("hidden"), true);
    }
  });

  it("closes only for an answer that went into the note, never for a stop, an answer to read or a failure", () => {
    const closes = generator.match(/closeAfterWrite\([^)]*\)/g) || [];
    assert.deepEqual(closes, ["closeAfterWrite(said)", "closeAfterWrite(said)", "closeAfterWrite(wrote)"]);
    assert.match(generator, /offerEditUndo\(record\);\n\s+offerRetry\(\);\n\s+if \(!stopped\) closeAfterWrite\(said\);/);
    assert.match(generator, /offerUndo\(undoTo, record\.after\);\n\s+\}\n\s+offerRetry\(\);\n\s+if \(wrote\) closeAfterWrite\(wrote\);/);
    // The only way the panel hides is the one switch.
    const hides = generator.match(/aiContainer\.classList\.(?:toggle|add)\("hidden"[^)]*\)/g) || [];
    assert.deepEqual(hides, ['aiContainer.classList.toggle("hidden", !open)']);
    assert.match(html, /<div id="ai-done" class="ai-done hidden" role="status" aria-live="polite">/);
    assert.match(rule(".ai-done"), /position: absolute;/);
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

  // An error the settings fix links to them by the name Settings gives them.
  it("is named as Settings names it in the link under an error", () => {
    assert.match(generator, /link\.textContent = ["']Open Settings > AI \/ LLMs["'];/);
    assert.doesNotMatch(generator, /AI\/LLM/);
  });
});

describe("an edit", () => {
  it("goes into the note change by change, with the AI's caret shown, and never streams the note again", async () => {
    // Only a new note streams into the note.
    assert.match(generator, /const live = mode === "new";/);
    assert.match(generator, /setAiCursor\(place\.start\);\n\s+await wait\(\);/);
    // Brought to the first change only: brought to each, the note jumped up
    // and down. No pause behind another tab, where each took a second.
    assert.match(generator, /if \(!shown && !tabHidden\(\)\) revealInNote\(place\.start\);\n\s+shown = true;/);
    assert.match(generator, /const wait = \(\) => \(tabHidden\(\) \? null : sleep\(pause\)\);/);
    assert.match(generator, /applyAt\(now\.start, now\.end, hunk\.after\);/);
    const overlay = await readFile(new URL("../cursorOverlay.js", import.meta.url), "utf8");
    assert.match(overlay, /export function setAiCursor\(offset\)/);
    assert.match(overlay, /name: "AI"/);
  });

  it("sends the part alone to the model, with room for the part and not a whole note", () => {
    assert.match(generator, /editMessages\(prompt, part, memText,/);
    assert.match(generator, /maxTokens: partOnly \? editTokens\(part\) : fitted\?\.cut \? NOTE_ANSWER_TOKENS : 4096/);
    // The recent chats do not go with an edit: a small model wrote them into the note.
    assert.match(generator, /const memText = \(scope \? "" : memory\?\.text \|\| ""\) \+ \(news \? newsContext\(news\) : ""\);/);
  });
});

// Behind another tab no frames are drawn and a timer waits a second or more:
// a run there showed nothing as it went, and its changes went in a second or
// two apart.
describe("a run behind another tab", () => {
  it("goes on as it is written, and its changes go in without a pause", () => {
    assert.match(generator, /function tabHidden\(\) \{\n\s+return document\.hidden \|\| document\.documentElement\.dataset\.peerskyTab === "hidden";/);
    const next = generator.slice(generator.indexOf("function nextDraw("), generator.indexOf("function revealInNote("));
    assert.match(next, /requestAnimationFrame\(/);
    assert.match(next, /setTimeout\(\(\) => \{\n\s+cancelAnimationFrame\(id\);\n\s+draw\(\);\n\s+\}, tabHidden\(\) \? 250 : 1000\);/);
    const running = generator.slice(generator.indexOf("async function run("), generator.indexOf("await untilPageStays();"));
    assert.match(running, /if \(!cancelDraw\) cancelDraw = nextDraw\(draw\);/);
    assert.doesNotMatch(running, /requestAnimationFrame/);
    assert.match(generator, /const wait = \(\) => \(tabHidden\(\) \? null : sleep\(pause\)\);/);
    assert.match(generator, /if \(!shown && !tabHidden\(\)\) revealInNote\(place\.start\);/);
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

// An old prompt opened in History while a run wrote a note went into the
// note at once, and the run and what the note had were gone.
describe("History during a run", () => {
  const history = generator.slice(generator.indexOf("// ---- History ----"), generator.indexOf("function genSessionId"));
  const use = history.slice(history.indexOf("function useFromHistory"), history.indexOf("function retryFromHistory"));

  it("opens an item as a view, and only Use this puts it into the note", () => {
    assert.ok(history.length > 0 && use.length > 0);
    assert.doesNotMatch(history.replace(use, ""), /markdownInput\.value\s*=|replaceNote\(|editNote\(/);
    assert.match(history, /\(\) => showMemoryView\(entry\)/);
    assert.match(history, /\(\) => showStoppedView\(stoppedJob\)/);
  });

  it("puts nothing in while a run goes or the host is away, as one change Undo takes back", () => {
    assert.match(use, /if \(useBlocked\(\{ text, running: !!job, readOnly: markdownInput\.readOnly \}\)\) return refreshView\(\);\n\s+const before = markdownInput\.value;\n\s+replaceNote\(text\);/);
    assert.match(use, /offerUndo\(before, markdownInput\.value\);/);
    assert.match(history, /use\.disabled = !!blocked;/);
  });

  it("lists the run going first, says what it does, and lists it as any other once it is kept", () => {
    assert.match(history, /running: job \? \{ prompt: combinePrompts\(job\.prompts\), status: job\.status \} : null,/);
    assert.match(history, /badge: "In progress"/);
    assert.match(generator, /current\.status = `[^`]+`;\n\s+setStatus\(current\.status, "busy"\);\n\s+historyStatus\(current\);/);
    assert.match(generator, /if \(busy\) historyChanged\(\);/);
    assert.match(generator, /\/\/ Saved to AI memory by now: History lists it as any other\.\n\s+historyChanged\(\);\n\s+\/\/ What was sent while it wrote runs now/);
  });

  it("goes back to the note and the run as they are", () => {
    assert.match(history, /function backToCurrent\(\) \{\n\s+if \(historyDialog\?\.open\) historyDialog\.close\(\);\n\s+setPanelOpen\(true\);\n\}/);
    assert.match(history, /historyElement\("button", "bar-button quiet ai-history-current", "Back to current"\)/);
  });

  it("closes with the note it belongs to", () => {
    assert.match(generator, /\/\/ History belongs to the note left\.\n\s+if \(historyDialog\?\.open\) historyDialog\.close\(\);/);
  });
});

describe("the Local AI button", () => {
  // It drew a copy of an icon set's robot. PeerSky has its own now, and the
  // button draws PeerSky's file, so the two never differ.
  it("draws PeerSky's own robot, not a copy", () => {
    assert.match(rule(".ai-toggle-icon"), /\bmask: url\("peersky:\/\/static\/assets\/svg\/robot\.svg"\) center \/ contain no-repeat;/);
    assert.equal(existsSync(new URL("../assets/svg/robot.svg", import.meta.url)), false);
  });
});
