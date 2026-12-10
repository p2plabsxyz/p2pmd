// What to tell the person when Export PDF did not end in a PDF. PeerSky
// answers with { error } (pdf-export-ipc.js): "too-large" for a note over its
// size limit, "not-saved" for a PDF it could not write where they chose, and
// "failed" for one it could not make. A PDF saved with { incomplete } lacks
// what did not load in time. Nothing is said for a PDF saved whole, nor when
// they closed the Save dialog.
export function pdfExportProblem(result) {
  if (result?.incomplete && !result.error) {
    return "The PDF was saved without the pictures that took too long to load.";
  }
  if (!result?.error) return "";
  if (result.error === "too-large") {
    return "This note is too big to export as a PDF. Take out some pictures or make them smaller, then try again.";
  }
  if (result.error === "not-saved") {
    return "The PDF could not be saved there. Try again and pick another folder.";
  }
  return "The PDF could not be made. Try again.";
}
