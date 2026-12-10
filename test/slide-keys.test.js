// While a note shows as slides, Space and the arrows move them, but not from
// a field: the AI prompt lost its spaces after a note turned into slides.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { slideKeyFor } from "../slide-keys.js";

// Just enough of an element for closest(): it matches a selector list that
// names it.
function el(name) {
  return { closest: (selector) => (selector.split(",").some((s) => s.trim().startsWith(name)) ? {} : null) };
}

const page = el("body");
const prompt = el("textarea");

describe("keys while slides show", () => {
  it("moves the slides from the page", () => {
    assert.equal(slideKeyFor({ key: " ", target: page }), "next");
    assert.equal(slideKeyFor({ key: "ArrowRight", target: page }), "next");
    assert.equal(slideKeyFor({ key: "ArrowUp", target: page }), "previous");
    assert.equal(slideKeyFor({ key: "Home", target: page }), "first");
    assert.equal(slideKeyFor({ key: "End", target: page }), "last");
    assert.equal(slideKeyFor({ key: "Escape", target: page }), "exit");
    assert.equal(slideKeyFor({ key: "a", target: page }), null);
  });

  it("leaves every key in a field to the field", () => {
    for (const target of [prompt, el("input"), el("select"), el("[contenteditable]")]) {
      for (const key of [" ", "ArrowLeft", "ArrowRight", "Home", "End", "Escape"]) {
        assert.equal(slideKeyFor({ key, target }), null, key);
      }
    }
  });

  it("lets Space press a button, and the arrows still move the slides from one", () => {
    assert.equal(slideKeyFor({ key: " ", target: el("button") }), null);
    assert.equal(slideKeyFor({ key: "ArrowRight", target: el("button") }), "next");
  });

  it("leaves shortcuts and keys already taken alone", () => {
    assert.equal(slideKeyFor({ key: "ArrowRight", target: page, metaKey: true }), null);
    assert.equal(slideKeyFor({ key: " ", target: page, defaultPrevented: true }), null);
    assert.equal(slideKeyFor({ key: " ", target: page, isComposing: true }), null);
  });
});
