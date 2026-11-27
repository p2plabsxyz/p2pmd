// AI turned off in PeerSky's Settings: PeerSky marks its own pages
// data-peersky-ai="off" and tells them with a peersky-ai-change event.
// Local AI is then not there at all, and what was open of it closes.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
const generator = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");

describe("with AI off in PeerSky", () => {
  it("hides the Local AI button, its panel and its logs", () => {
    assert.match(css, /html\[data-peersky-ai="off"\] #ai-toggle-container,\nhtml\[data-peersky-ai="off"\] #ai-container,\nhtml\[data-peersky-ai="off"\] #aiLogDialog,\nhtml\[data-peersky-ai="off"\] \.ai-done \{\n\s+display: none !important;\n\}/);
  });

  it("closes the panel, the logs and History as AI goes off", () => {
    const start = generator.indexOf('document.addEventListener("peersky-ai-change"');
    assert.ok(start !== -1);
    const handler = generator.slice(start, generator.indexOf("});", start));
    assert.match(handler, /dataset\.peerskyAi !== "off"\) return/);
    assert.match(handler, /setPanelOpen\(false\)/);
    assert.match(handler, /hideDone\(\)/);
    assert.match(handler, /aiLogDialog\.close\(\)/);
    assert.match(handler, /if \(historyDialog\?\.open\) historyDialog\.close\(\);/);
  });

  it("shows everything as before where PeerSky says nothing", () => {
    // Outside PeerSky the page has no mark, and every rule needs it.
    assert.doesNotMatch(css, /\[data-peersky-ai\]\s/);
    assert.doesNotMatch(css, /html:not\(\[data-peersky-ai/);
  });
});
