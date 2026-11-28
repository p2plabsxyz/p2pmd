// Export PDF that made no PDF did nothing the person could see: a note too
// big for it, a folder that could not be written to, a print that failed.
// PeerSky says which (pdf-export-ipc.js), and the page tells the person.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pdfExportProblem } from "../pdf-export-problem.js";

const app = await readFile(new URL("../p2p.js", import.meta.url), "utf8");
const ipc = await readFile(new URL("../pdf-export-ipc.js", import.meta.url), "utf8");
const start = app.indexOf("async function exportToPdf() {");
const exportToPdf = app.slice(start, app.indexOf("const blob = new Blob([html]", start));

describe("what Export PDF tells the person", () => {
  it("is nothing when the PDF was saved or the Save dialog was closed", () => {
    for (const result of [{ canceled: false, filePath: "/home/me/note.pdf" }, { canceled: true }, {}, null, undefined]) {
      assert.equal(pdfExportProblem(result), "", JSON.stringify(result));
    }
  });

  it("says a note is too big, and what to do about it", () => {
    assert.equal(pdfExportProblem({ canceled: false, error: "too-large" }), "This note is too big to export as a PDF. Take out some pictures or make them smaller, then try again.");
  });

  it("says a PDF could not be saved where they chose", () => {
    assert.equal(pdfExportProblem({ canceled: false, error: "not-saved" }), "The PDF could not be saved there. Try again and pick another folder.");
  });

  it("says a PDF was saved without the pictures that never came", () => {
    assert.equal(pdfExportProblem({ canceled: false, filePath: "/home/me/note.pdf", incomplete: true }), "The PDF was saved without the pictures that took too long to load.");
  });

  it("says a PDF could not be made, for a failure of any other name", () => {
    for (const error of ["failed", "something-new", true]) {
      assert.equal(pdfExportProblem({ canceled: false, error }), "The PDF could not be made. Try again.");
    }
  });

  it("knows every reason PeerSky gives", () => {
    const reasons = [...ipc.matchAll(/^export const [A-Z_]+ = "([a-z-]+)";$/gm)].map((match) => match[1]);
    assert.deepEqual(reasons, ["too-large", "failed", "not-saved"]);
    const texts = reasons.map((error) => pdfExportProblem({ error }));
    assert.equal(new Set(texts).size, 3);
    for (const text of texts) assert.match(text, /^(This note|The PDF) .+\.$/);
  });
});

describe("Export PDF in the page", () => {
  it("waits for PeerSky's answer and tells the person what went wrong", () => {
    assert.match(exportToPdf, /result = await window\.peersky\.printToPdf\(html, fileName\);/);
    assert.match(exportToPdf, /const problem = pdfExportProblem\(result\);\s+if \(problem\) alert\(problem\);/);
  });

  it("tells them too when the call itself fails", () => {
    assert.match(exportToPdf, /\} catch \{\s+result = \{ error: "failed" \};\s+\}/);
  });

  it("closes the Export menu either way", () => {
    assert.match(exportToPdf, /if \(exportMenu\?\.open\) exportMenu\.open = false;\s+const problem/);
    assert.doesNotMatch(exportToPdf, /printToPdf\(html, fileName\)\.finally/);
  });
});
