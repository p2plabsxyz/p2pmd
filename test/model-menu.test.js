// The model menu under Local AI's prompt. model-menu.js is the same
// file in P2PMD and PeerPad, and so is this test.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { AUTOMATIC, cleanList, menuEntries, movedText, pillText, resolveChoice, routeModel, routeText, memoryInUse, savedChoice, saveChoice, storageKey } from "../model-menu.js";

const LIST = cleanList({
  builtin: true,
  selected: "",
  models: [
    { id: "a", name: "Qwen3.5 0.8B", where: "This computer", local: true, vision: false, bytes: 1 },
    { id: "b", name: "Gemma 3 4B", where: "Studio and 2 more", local: false, vision: true },
    { id: "", name: "No id" },
    { name: "No id either" }
  ]
});

function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
}

describe("the model menu", () => {
  it("lists Automatic first, then each model with where it is", () => {
    const rows = menuEntries(LIST, "b");
    assert.deepEqual(rows.map((r) => r.label), ["Automatic", "Qwen3.5 0.8B \u00b7 This computer", "Gemma 3 4B \u00b7 Studio and 2 more"]);
    assert.equal(rows[0].note, "Picks a model for each prompt");
    assert.deepEqual(rows.map((r) => r.checked), [false, false, true]);
    assert.deepEqual(rows.map((r) => r.vision), [false, false, true]);
  });

  it("keeps the pick per app", () => {
    const storage = memoryStorage();
    assert.equal(storageKey("p2pmd"), "peersky:model:p2pmd");
    assert.equal(savedChoice("p2pmd", storage), null);
    saveChoice("p2pmd", "b", storage);
    saveChoice("peerpad", AUTOMATIC, storage);
    assert.equal(savedChoice("p2pmd", storage), "b");
    assert.equal(savedChoice("peerpad", storage), "");
    assert.equal(savedChoice("p2pmd", { getItem() { throw new Error("blocked"); } }), null);
  });

  it("uses the pick while it is there, and Automatic once it is gone", () => {
    assert.deepEqual(resolveChoice("b", LIST), { model: "b", gone: false });
    assert.deepEqual(resolveChoice("", LIST), { model: AUTOMATIC, gone: false });
    assert.deepEqual(resolveChoice("gone-model", LIST), { model: AUTOMATIC, gone: true });
    // Nothing picked here: Settings' choice.
    assert.deepEqual(resolveChoice(null, { ...LIST, selected: "a" }), { model: "a", gone: false });
    assert.deepEqual(resolveChoice(null, { ...LIST, selected: "missing" }), { model: AUTOMATIC, gone: false });
    // No list yet, or AI off: nothing is gone.
    assert.deepEqual(resolveChoice("b", cleanList({ builtin: true, models: [] })), { model: "b", gone: false });
  });

  it("shows another server's model with nothing to pick", () => {
    const other = cleanList({ builtin: false, selected: "llama3", models: [{ id: "llama3", name: "llama3", where: "" }] });
    assert.equal(pillText(other, AUTOMATIC), "llama3");
    assert.deepEqual(resolveChoice("b", other), { model: AUTOMATIC, gone: false });
    assert.equal(pillText(LIST, "b"), "Gemma 3 4B");
    assert.equal(pillText(LIST, AUTOMATIC), "Automatic");
    assert.equal(pillText(null, "b"), "Automatic");
  });

  it("keeps names short and on one line", () => {
    const list = cleanList({ builtin: true, models: [{ id: "x", name: "Bad\nname\u0007" + "x".repeat(300), where: "Desk\ttop" }] });
    assert.equal(list.models[0].name.includes("\n"), false);
    assert.ok(list.models[0].name.length <= 120);
    assert.equal(list.models[0].where, "Desk top");
  });
});

describe("where an answer runs", () => {
  it("names the model and the place", () => {
    assert.equal(routeText({ local: true, mode: "delegate", stages: [] }, "Qwen3.5 0.8B"), "Qwen3.5 0.8B on this computer");
    assert.equal(routeText({ local: false, executorName: "Studio", mode: "delegate", stages: [] }, "Qwen3.5 9B"), "Qwen3.5 9B on Studio");
    assert.equal(routeText({ public: true }, "M"), "M on the public mesh");
    assert.equal(routeText({ mode: "pipeline", stages: [{}, {}, {}] }, "M"), "M split across 3 devices");
    assert.equal(routeText({ local: false }, ""), "On another device");
    assert.equal(routeText(null, "M"), "M");
  });

  it("with Automatic, names the model it picked by its name, not its alias", () => {
    const route = { local: true, choice: { model: { id: "a", name: "Qwen3.5 0.8B", alias: "qwen3.5-0.8b:q4_k_m" } } };
    assert.equal(routeText(route, ""), "Qwen3.5 0.8B on this computer");
  });
});

// Beside the device an answer runs on, the status says how much memory it
// holds there, and that it is in use: a bare "1.9 GB" read as the model's
// size, or as what is free.
describe("an answer that went on on another device", () => {
  it("says where it went on, with the model it went on with", () => {
    const moved = { from: "a".repeat(64), fromName: "iPhone", to: "b".repeat(64), toName: "Mac mini", afterTokens: 40, code: "ERR_ENGINE" };
    assert.equal(movedText(moved, "Qwen3.5 4B"), "Qwen3.5 4B continued on Mac mini");
    // Automatic picked another model to go on with.
    assert.equal(movedText({ ...moved, model: { id: "c".repeat(64), name: "Qwen3.5 9B", alias: "qwen3.5-9b:q4_k_m" } }, "Qwen3.5 4B"), "Qwen3.5 9B continued on Mac mini");
    assert.equal(movedText({ ...moved, toName: "" }, ""), "Continued on another device");
    assert.equal(movedText(null, "M"), "M continued on another device");
    // The model the route named, Automatic's pick first, by its name; an
    // alias only when it has no name.
    assert.equal(routeModel({ choice: { model: { name: "Qwen3.5 4B", alias: "qwen3.5-4b:q4_k_m" } } }, "Automatic"), "Qwen3.5 4B");
    assert.equal(routeModel({ choice: { model: { alias: "qwen3.5-4b:q4_k_m" } } }, "Automatic"), "qwen3.5-4b:q4_k_m");
    assert.equal(routeModel(null, "Qwen3.5 4B"), "Qwen3.5 4B");
  });

  it("is what the Local AI status says once the answer moved", () => {
    const source = readFileSync(new URL("../ai-generator.js", import.meta.url), "utf8");
    assert.match(source, /if \(value\?\.recovered && typeof value\.recovered === ["']object["']\) \{\n\s+where = movedText\(value\.recovered, answeredBy\);/);
  });
});

describe("the memory an answer holds while it runs", () => {
  it("is said as memory in use", () => {
    assert.equal(memoryInUse({ devices: [{ id: "a", name: "MacBook", bytes: 1834122496, self: true }] }), "1.7 GB memory in use");
  });

  it("names each device of a split", () => {
    const route = { mode: "pipeline", devices: [{ name: "MacBook", bytes: 3328599654, self: true }, { name: "Studio", bytes: 5583457485 }] };
    assert.equal(memoryInUse(route), "MacBook 3.1 GB \u00b7 Studio 5.2 GB memory in use");
  });

  it("says nothing when the route does not say", () => {
    assert.equal(memoryInUse(null), "");
    assert.equal(memoryInUse({ local: true }), "");
    assert.equal(memoryInUse({ devices: [{ name: "x", bytes: 0 }, { name: "y" }] }), "");
  });
});
