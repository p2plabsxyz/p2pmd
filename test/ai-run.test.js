// How Local AI reads an answer and takes prompts sent while it runs.
// ai-run.js is the same file in P2PMD and PeerPad, and so is this test.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { streamChat, whenSent, combinePrompts, StalledError, waitStatus, sendsPrompt } from "../ai-run.js";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A bridge like PeerSky's: a stream id, then pieces at the given gaps.
function fakeBridge(gaps, { piece = (i) => ({ content: `w${i} ` }) } = {}) {
  const calls = { returned: 0, next: 0 };
  return {
    calls,
    chatStream: async () => 7,
    iteratorNext: async (id) => {
      assert.equal(id, 7);
      const i = calls.next++;
      if (i >= gaps.length) return { done: true };
      await wait(gaps[i]);
      return { done: false, value: piece(i) };
    },
    iteratorReturn: async () => { calls.returned++; }
  };
}

describe("what a prompt sent meanwhile does", () => {
  it("starts, starts again with both, or waits", () => {
    assert.equal(whenSent({ running: false }), "start");
    assert.equal(whenSent({ running: true, writing: false }), "restart");
    assert.equal(whenSent({ running: true, writing: true }), "queue");
  });

  it("puts prompts together as one", () => {
    assert.equal(combinePrompts(["  one  "]), "one");
    assert.equal(combinePrompts(["", "  "]), "");
    assert.equal(combinePrompts(["Make a table of animals", "add their lifespan"]), "Do all of these in one answer:\n\n1. Make a table of animals\n\n2. add their lifespan");
  });
});

// Enter made a new line, and only Ctrl/Cmd+Enter sent: in AI Chat, Enter
// sends.
describe("the keys that send a prompt", () => {
  it("sends on Enter and Ctrl/Cmd+Enter, and Shift+Enter makes a new line", () => {
    assert.equal(sendsPrompt({ key: "Enter" }), true);
    assert.equal(sendsPrompt({ key: "Enter", metaKey: true }), true);
    assert.equal(sendsPrompt({ key: "Enter", ctrlKey: true }), true);
    assert.equal(sendsPrompt({ key: "Enter", shiftKey: true }), false);
  });

  it("leaves an input method's Enter and every other key alone", () => {
    assert.equal(sendsPrompt({ key: "Enter", isComposing: true }), false);
    for (const key of ["a", " ", "Tab", "Escape", "ArrowDown"]) assert.equal(sendsPrompt({ key }), false);
    assert.equal(sendsPrompt(null), false);
  });
});

describe("reading an answer", () => {
  it("never cuts off a slow model that keeps writing", async () => {
    // Twelve pieces 40 ms apart: half a second in all, past any 100 ms
    // deadline, but never 100 ms without a word.
    const bridge = fakeBridge(Array(12).fill(40));
    let text = "";
    await streamChat({}, new AbortController().signal, (v) => { text += v.content; }, { bridge, firstMs: 100, nextMs: 100 });
    assert.equal(text.trim().split(" ").length, 12);
    assert.equal(bridge.calls.returned, 1);
  });

  it("stops a model that goes quiet, and closes the stream", async () => {
    const bridge = fakeBridge([10, 10, 300]);
    let text = "";
    await assert.rejects(
      streamChat({}, new AbortController().signal, (v) => { text += v.content; }, { bridge, firstMs: 500, nextMs: 80 }),
      (error) => error instanceof StalledError && /sent nothing for a second/.test(error.message)
    );
    assert.equal(text, "w0 w1 ");
    assert.equal(bridge.calls.returned, 1);
  });

  it("waits longer for the first piece than for the rest", async () => {
    const bridge = fakeBridge([150, 10]);
    let text = "";
    await streamChat({}, new AbortController().signal, (v) => { text += v.content; }, { bridge, firstMs: 400, nextMs: 50 });
    assert.equal(text, "w0 w1 ");
  });

  it("ends at once on Stop and closes the stream", async () => {
    const bridge = fakeBridge([10, 1000]);
    const controller = new AbortController();
    let text = "";
    const started = Date.now();
    const done = streamChat({}, controller.signal, (v) => { text += v.content; }, { bridge });
    await wait(60);
    controller.abort();
    await done;
    assert.ok(Date.now() - started < 500);
    assert.equal(text, "w0 ");
    assert.equal(bridge.calls.returned, 1);
  });

  it("reads window.llm's stream when there is no bridge", async () => {
    const llm = {
      chat: () => ({
        async * [Symbol.asyncIterator]() {
          yield { content: "a" };
          yield "b";
        }
      })
    };
    const got = [];
    await streamChat({}, new AbortController().signal, (v) => got.push(v), { llm });
    assert.deepEqual(got, [{ content: "a" }, "b"]);
  });
});

// The AI engine waits instead of failing while another answer has the
// model: PeerSky's own pages hear of it in pieces of their own.
describe("an answer that waits for another", () => {
  it("says it waits, and how many answers are ahead", () => {
    assert.equal(waitStatus({ waiting: { reason: "memory", ahead: 0 } }), "Waiting for another answer to finish");
    assert.equal(waitStatus({ waiting: { reason: "memory", ahead: 2 } }), "Waiting for another answer to finish (2 ahead)");
    assert.equal(waitStatus({ waiting: { reason: "busy", ahead: 0 } }), "Waiting: your devices are busy");
    // A device gone quiet while it wrote the answer: said, with its name.
    assert.equal(waitStatus({ waiting: { reason: "silent", ahead: 0, devices: [{ name: "Laptop" }] } }), "Laptop is not answering. Still trying.");
    assert.equal(waitStatus({ waiting: { reason: "silent", ahead: 0 } }), "A device is not answering. Still trying.");
  });

  it("says the model is loading, and which device waits on what", () => {
    assert.equal(waitStatus({ waiting: { reason: "busy", ahead: 0, why: "loading" } }), "Loading the model");
    assert.equal(waitStatus({ waiting: { reason: "busy", ahead: 0, why: "loading", devices: [{ name: "Studio" }] } }), "Loading the model on Studio");
    assert.equal(waitStatus({ waiting: { reason: "busy", ahead: 0, why: "memory", devices: [{ name: "Studio" }, { name: "Laptop" }] } }), "Waiting for Studio and Laptop to free up memory");
    assert.equal(waitStatus({ waiting: { reason: "busy", ahead: 0, why: "slots", devices: [{ name: "Studio" }] } }), "Waiting for Studio to finish other requests");
    assert.equal(waitStatus({ waiting: { reason: "busy", ahead: 0, devices: [{ name: "Studio" }] } }), "Waiting for Studio to be free");
    // A stranger's device is never named: the words stay general.
    assert.equal(waitStatus({ waiting: { reason: "busy", ahead: 0, devices: [] } }), "Waiting: your devices are busy");
  });

  it("stops saying so once it may start", () => {
    assert.equal(waitStatus({ waiting: false }), "");
  });

  it("leaves every other piece alone", () => {
    assert.equal(waitStatus({ content: "Hi" }), null);
    assert.equal(waitStatus({ route: { local: true } }), null);
    assert.equal(waitStatus("Hi"), null);
    assert.equal(waitStatus(null), null);
  });

  it("goes by its own words, not whatever a piece holds", () => {
    assert.equal(waitStatus({ waiting: { reason: "<b>x</b>", ahead: -3 } }), "Waiting for another answer to finish");
    assert.equal(waitStatus({ waiting: { reason: "memory", ahead: 1.5 } }), "Waiting for another answer to finish");
  });
});
