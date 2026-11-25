// A paper's preview is laid out in pages, and a paragraph that does not fit is
// split between two. The split kept only its words, so a figure at a page
// break lost its picture, and links, bold, code and math there became plain
// text. PeerSky's test/integration/p2pmd-paper-pages.e2e.test.js lays a long
// paper out in Electron and checks what the pages hold.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../noteEditor.js", import.meta.url), "utf8");
const split = source.slice(source.indexOf("const IEEE_WHOLE_INLINE"), source.indexOf("function hasPageOverflow("));

describe("Paper pages", () => {
  it("splits a paragraph's own markup, not its words", () => {
    assert.match(split, /const range = document\.createRange\(\);/);
    assert.match(split, /part\.appendChild\(range\.cloneContents\(\)\);/);
    assert.doesNotMatch(split, /\.textContent = /);
    assert.doesNotMatch(split, /\.split\(\/\\s\+\/\)/);
  });

  it("never breaks inside math or code", () => {
    assert.match(split, /const IEEE_WHOLE_INLINE = "\.katex, \.katex-display, code, kbd, samp";/);
    assert.match(split, /if \(!node\.parentElement\?\.closest\(IEEE_WHOLE_INLINE\)\)/);
  });

  it("moves a picture with its caption", () => {
    assert.match(split, /if \(paragraphNode\.querySelector\(IEEE_PICTURES\)\) return null;/);
  });

  it("breaks only where there is text on both sides", () => {
    assert.match(split, /if \(start > firstText && end <= lastText\)/);
  });
});
