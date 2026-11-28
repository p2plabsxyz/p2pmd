// Export PDF asks PeerSky's main process to show a Save dialog and write a
// file (pdf-export-ipc.js). It answered any page that reached its channel,
// with whatever the page sent. It now answers PeerSky's own P2P apps only,
// checks what they send, and shows one Save dialog at a time.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// The file imports Electron, which this suite does not have, so its import
// is swapped for the stand-ins below and the rest runs as it is.
const ELECTRON_IMPORT = 'import { app, BrowserWindow, dialog, ipcMain } from "electron";';
const source = await readFile(new URL("../pdf-export-ipc.js", import.meta.url), "utf8");
assert.ok(source.includes(ELECTRON_IMPORT));

const out = await mkdtemp(path.join(os.tmpdir(), "p2pmd-pdf-"));
const electron = {
  handlers: {},
  saveDialogs: [],
  printed: [],
  openWindows: 0,
  // What the next Save dialog answers; a test may hold it open.
  answer: async () => ({ canceled: true })
};
class PrintWindow {
  constructor() {
    electron.openWindows++;
    this.closed = false;
    this.webContents = { printToPDF: async () => Buffer.from("%PDF-1.4 test") };
  }
  async loadURL(address) { electron.printed.push(address); }
  isDestroyed() { return this.closed; }
  close() { this.closed = true; electron.openWindows--; }
}
PrintWindow.fromWebContents = (contents) => contents.window ?? null;
globalThis.__p2pmdPdfElectron = {
  app: { getPath: () => "/home/me/Downloads" },
  BrowserWindow: PrintWindow,
  dialog: {
    showSaveDialog: async (parent, options) => {
      electron.saveDialogs.push({ parent, options });
      return electron.answer(options);
    }
  },
  ipcMain: { handle: (channel, fn) => { electron.handlers[channel] = fn; } }
};
const { MAX_ADDRESS_LENGTH, mayExportPdf, pdfFileName, printAddress, setupP2pmdPdfExportIpc } = await import(
  "data:text/javascript," + encodeURIComponent(source.replace(
    ELECTRON_IMPORT,
    "const { app, BrowserWindow, dialog, ipcMain } = globalThis.__p2pmdPdfElectron;"
  ))
);
setupP2pmdPdfExportIpc();
const exportPdf = electron.handlers["p2pmd-print-to-pdf"];

// A tab's page, and a frame inside another frame.
const page = (url) => ({ url, parent: null });
const frameIn = (url, parent) => ({ url, parent });
const WINDOW = { name: "window" };
const from = (frame, window = WINDOW) => ({ senderFrame: frame, sender: { window } });
const P2PMD = "peersky://p2p/p2pmd/?protocol=hyper&roomKey=abc";
const DOC = "<!DOCTYPE html><html><body><p>Hello</p></body></html>";
const refusal = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error.message;
  }
  return "answered";
};

describe("who may export a PDF", () => {
  it("lets PeerSky's own P2P apps", () => {
    for (const url of [P2PMD, "peersky://p2p/p2pmd/", "peersky://p2p/ai-chat/", "peersky://p2p/ai-chat/index.html#chat", "peersky://p2p/"]) {
      assert.equal(mayExportPdf(page(url)), true, url);
    }
  });

  it("refuses every other page", () => {
    const others = [
      "hyper://abc123/app/index.html",
      "ipfs://bafyabc/",
      "ipns://example.com/",
      "hs://abc/",
      "peersky://myapps/notes/",
      "peersky://myapps/p2p/",
      "peersky://settings",
      "peersky://home/",
      "peersky://p2p.example.com/p2pmd/",
      "peersky://x@settings/p2p/p2pmd/",
      "https://example.com/p2p/p2pmd/",
      "http://localhost:8080/",
      "file:///tmp/p2p/p2pmd/index.html",
      "about:blank",
      "data:text/html,peersky://p2p/p2pmd/",
      "not a url",
      "",
      undefined,
      null
    ];
    for (const url of others) assert.equal(mayExportPdf(page(url)), false, String(url));
    assert.equal(mayExportPdf(null), false);
    assert.equal(mayExportPdf(undefined), false);
  });

  it("lets a frame of the same app, and no frame of another site or app", () => {
    const top = page(P2PMD);
    assert.equal(mayExportPdf(frameIn("peersky://p2p/p2pmd/peers.html", top)), true);
    // Another site's frame inside a P2P app.
    assert.equal(mayExportPdf(frameIn("hyper://abc123/", top)), false);
    assert.equal(mayExportPdf(frameIn("about:blank", top)), false);
    // A P2P app framed by another page, or by another of the apps.
    assert.equal(mayExportPdf(frameIn(P2PMD, page("hyper://abc123/"))), false);
    assert.equal(mayExportPdf(frameIn(P2PMD, page("peersky://myapps/notes/"))), false);
    assert.equal(mayExportPdf(frameIn(P2PMD, page("peersky://p2p/ai-chat/"))), false);
    // The same app again, but through another site's frame.
    assert.equal(mayExportPdf(frameIn(P2PMD, frameIn("https://example.com/", top))), false);
  });

  it("refuses a frame that is gone", () => {
    const gone = { get url() { throw new Error("Render frame was disposed before WebFrameMain could be accessed"); } };
    assert.equal(mayExportPdf(gone), false);
    assert.equal(mayExportPdf({ url: P2PMD, get parent() { throw new Error("disposed"); } }), false);
  });
});

describe("the Export PDF channel", () => {
  it("is refused to a page that is not PeerSky's own, before any dialog", async () => {
    const before = electron.saveDialogs.length;
    for (const url of ["hyper://abc123/", "ipfs://bafyabc/", "peersky://myapps/notes/", "peersky://settings", "https://example.com/", "not a url"]) {
      assert.equal(await refusal(exportPdf(from(page(url)), { html: DOC, fileName: "a.pdf" })), "Forbidden", url);
    }
    assert.equal(await refusal(exportPdf(from(frameIn("hyper://abc123/", page(P2PMD))), { html: DOC, fileName: "a.pdf" })), "Forbidden");
    assert.equal(await refusal(exportPdf(from(null), { html: DOC, fileName: "a.pdf" })), "Forbidden");
    assert.equal(await refusal(exportPdf({}, { html: DOC, fileName: "a.pdf" })), "Forbidden");
    assert.equal(electron.saveDialogs.length, before);
    assert.equal(electron.openWindows, 0);
  });

  it("refuses what is not a document and a name, before any dialog", async () => {
    const before = electron.saveDialogs.length;
    const bad = [
      undefined,
      null,
      "html",
      {},
      { html: DOC },
      { fileName: "a.pdf" },
      { html: 7, fileName: "a.pdf" },
      { html: [DOC], fileName: "a.pdf" },
      { html: DOC, fileName: { toString: () => "a.pdf" } },
      { html: DOC, fileName: null },
      { html: "a".repeat(MAX_ADDRESS_LENGTH + 1), fileName: "a.pdf" },
      // Short enough as text, too long once it is an address.
      { html: " ".repeat(MAX_ADDRESS_LENGTH / 2), fileName: "a.pdf" }
    ];
    for (const args of bad) {
      assert.equal(await refusal(exportPdf(from(page(P2PMD)), args)), "Invalid export", JSON.stringify(args)?.slice(0, 60));
    }
    assert.equal(electron.saveDialogs.length, before);
    assert.equal(electron.openWindows, 0);
  });

  it("writes the PDF where the person chose, and closes its print window", async () => {
    const filePath = path.join(out, "note.pdf");
    electron.answer = async () => ({ canceled: false, filePath });
    electron.printed.length = 0;
    const result = await exportPdf(from(page(P2PMD)), { html: DOC, fileName: "note.pdf" });
    assert.deepEqual(result, { canceled: false, filePath });
    assert.equal((await readFile(filePath, "utf8")).startsWith("%PDF-"), true);
    assert.deepEqual(electron.printed, [`data:text/html;charset=utf-8,${encodeURIComponent(DOC)}`]);
    assert.equal(electron.saveDialogs.at(-1).parent, WINDOW);
    assert.equal(electron.saveDialogs.at(-1).options.defaultPath, path.join("/home/me/Downloads", "note.pdf"));
    assert.equal(electron.openWindows, 0);
  });

  it("writes nothing when the person cancels", async () => {
    electron.answer = async () => ({ canceled: true });
    electron.printed.length = 0;
    assert.deepEqual(await exportPdf(from(page("peersky://p2p/ai-chat/")), { html: DOC, fileName: "chat.pdf" }), { canceled: true });
    assert.deepEqual(electron.printed, []);
  });

  it("shows one Save dialog at a time in a window", async () => {
    const answers = [];
    electron.answer = () => new Promise((resolve) => answers.push(resolve));
    const before = electron.saveDialogs.length;
    const first = exportPdf(from(page(P2PMD)), { html: DOC, fileName: "one.pdf" });
    // Asked again while the first dialog is up: dropped, with no dialog.
    assert.deepEqual(await exportPdf(from(page(P2PMD)), { html: DOC, fileName: "two.pdf" }), { canceled: true });
    assert.deepEqual(await exportPdf(from(page("peersky://p2p/ai-chat/")), { html: DOC, fileName: "three.pdf" }), { canceled: true });
    assert.equal(electron.saveDialogs.length, before + 1);
    // Another window has its own.
    const other = exportPdf(from(page(P2PMD), { name: "another window" }), { html: DOC, fileName: "four.pdf" });
    assert.equal(electron.saveDialogs.length, before + 2);
    answers[1]({ canceled: true });
    assert.deepEqual(await other, { canceled: true });
    // The first is still up until it is answered.
    assert.deepEqual(await exportPdf(from(page(P2PMD)), { html: DOC, fileName: "five.pdf" }), { canceled: true });
    assert.equal(electron.saveDialogs.length, before + 2);
    answers[0]({ canceled: true });
    assert.deepEqual(await first, { canceled: true });
  });

  it("asks again once the dialog is answered, whatever the answer", async () => {
    electron.answer = async () => ({ canceled: true });
    const window = { name: "a window" };
    const before = electron.saveDialogs.length;
    await exportPdf(from(page(P2PMD), window), { html: DOC, fileName: "a.pdf" });
    await exportPdf(from(page(P2PMD), window), { html: DOC, fileName: "a.pdf" });
    electron.answer = async () => { throw new Error("dialog failed"); };
    assert.equal(await refusal(exportPdf(from(page(P2PMD), window), { html: DOC, fileName: "a.pdf" })), "dialog failed");
    electron.answer = async () => ({ canceled: true });
    await exportPdf(from(page(P2PMD), window), { html: DOC, fileName: "a.pdf" });
    assert.equal(electron.saveDialogs.length, before + 4);
  });
});

describe("what is exported", () => {
  it("is a document no longer than Chromium loads as an address", () => {
    assert.equal(MAX_ADDRESS_LENGTH, 2 * 1024 * 1024);
    assert.equal(printAddress(DOC), `data:text/html;charset=utf-8,${encodeURIComponent(DOC)}`);
    assert.equal(printAddress(""), "data:text/html;charset=utf-8,");
    const prefix = "data:text/html;charset=utf-8,".length;
    assert.equal(printAddress("a".repeat(MAX_ADDRESS_LENGTH - prefix)).length, MAX_ADDRESS_LENGTH);
    assert.equal(printAddress("a".repeat(MAX_ADDRESS_LENGTH - prefix + 1)), null);
    for (const html of [undefined, null, 7, {}, [DOC]]) assert.equal(printAddress(html), null);
  });

  // encodeURIComponent throws on half of a character pair.
  it("takes a title cut in the middle of an emoji", () => {
    const cut = "<h1>Trip \ud83c</h1>";
    assert.equal(printAddress(cut), `data:text/html;charset=utf-8,${encodeURIComponent("<h1>Trip \ufffd</h1>")}`);
  });

  it("is named by the last part of the name given, and is always a PDF", () => {
    const names = {
      "trip-to-pune.pdf": "trip-to-pune.pdf",
      "Notes": "Notes.pdf",
      "report.PDF": "report.pdf",
      "page.html": "page.html.pdf",
      "../../etc/passwd": "passwd.pdf",
      "/Users/me/.ssh/id_ed25519": "id_ed25519.pdf",
      "C:\\Windows\\System32\\drivers.pdf": "drivers.pdf",
      "..\\..\\autoexec.bat": "autoexec.bat.pdf",
      "a\u0000b\nc\td.pdf": "abcd.pdf",
      "  spaced out  .pdf": "spaced out.pdf",
      "Give me three short tips for packing a bag..pdf": "Give me three short tips for packing a bag.pdf",
      "What now?...": "What now?.pdf",
      ".hidden": "hidden.pdf",
      ". . .gitconfig.pdf": "gitconfig.pdf",
      "v1.2 notes.pdf": "v1.2 notes.pdf",
      "\u0928\u094b\u091f.pdf": "\u0928\u094b\u091f.pdf",
      "": "p2pmd-document.pdf",
      ".pdf": "p2pmd-document.pdf",
      "..": "p2pmd-document.pdf",
      "...pdf": "p2pmd-document.pdf",
      "folder/": "p2pmd-document.pdf",
      "   ": "p2pmd-document.pdf"
    };
    for (const [given, expected] of Object.entries(names)) assert.equal(pdfFileName(given), expected, JSON.stringify(given));
  });

  it("has a name of a length a folder takes, cut between characters", () => {
    const long = pdfFileName("x".repeat(5000) + ".pdf");
    assert.equal(long.length, 120);
    assert.equal(long.endsWith(".pdf"), true);
    const emoji = pdfFileName("\ud83d\ude00".repeat(200));
    assert.equal(emoji, "\ud83d\ude00".repeat(116) + ".pdf");
    assert.equal(emoji.isWellFormed(), true);
    assert.equal(pdfFileName("half \ud83d"), "half.pdf");
    // Only the end of a very long name is looked at.
    assert.equal(pdfFileName("a/".repeat(1_000_000) + "end.pdf"), "end.pdf");
  });
});
