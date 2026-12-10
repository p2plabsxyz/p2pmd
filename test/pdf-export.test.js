// Export PDF asks PeerSky's main process to show a Save dialog and write a
// file (pdf-export-ipc.js). It answered any page that reached its channel,
// with whatever the page sent, and a note with a few pictures inline asked
// where to save and then wrote nothing. It now answers PeerSky's own P2P apps
// only, checks what they send, shows one Save dialog at a time, prints a big
// note, and says why when there is no PDF.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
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
  // What each print window asked its address for, and got.
  loads: [],
  windows: [],
  openWindows: 0,
  // The session the print windows are in, with the schemes it answers.
  schemes: new Map(),
  // What the next Save dialog answers; a test may hold it open.
  answer: async () => ({ canceled: true }),
  // How a print window loads its address: it asks the scheme's handler, as
  // Chromium does, and has then arrived at the document.
  load: async (contents, address) => {
    const response = await electron.schemes.get(address.slice(0, address.indexOf(":")))({ url: address });
    electron.loads.push({ address, status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    contents.emit("did-navigate");
  },
  print: async () => Buffer.from("%PDF-1.4 test")
};
const session = {
  protocol: {
    isProtocolHandled: (scheme) => electron.schemes.has(scheme),
    handle: (scheme, handler) => {
      assert.equal(electron.schemes.has(scheme), false, "handled twice");
      electron.schemes.set(scheme, handler);
    }
  }
};
class PrintContents extends EventEmitter {
  constructor() {
    super();
    this.session = session;
    this.stopped = false;
  }
  setWindowOpenHandler(handler) { this.openHandler = handler; }
  loadURL(address) { return electron.load(this, address); }
  stop() { this.stopped = true; }
  printToPDF(options) { return electron.print(options); }
}
class PrintWindow {
  constructor(options) {
    electron.openWindows++;
    electron.windows.push(this);
    this.options = options;
    this.closed = false;
    this.webContents = new PrintContents();
  }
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
const { FAILED, MAX_HTML_BYTES, NOT_SAVED, PRINT_POLICY, TOO_LARGE, mayExportPdf, pdfFileName, setupP2pmdPdfExportIpc } = await import(
  "data:text/javascript," + encodeURIComponent(source.replace(
    ELECTRON_IMPORT,
    "const { app, BrowserWindow, dialog, ipcMain } = globalThis.__p2pmdPdfElectron;"
  ))
);
setupP2pmdPdfExportIpc();
const exportPdf = electron.handlers["p2pmd-print-to-pdf"];
// The same channel with a load that is given up on after 30 ms.
setupP2pmdPdfExportIpc({ loadDeadlineMs: 30 });
const exportPdfSoon = electron.handlers["p2pmd-print-to-pdf"];
const ADDRESS = /^p2pmd-print:\/\/export\/[0-9a-f]{64}$/;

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
      { html: DOC, fileName: null }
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
    electron.loads.length = 0;
    const result = await exportPdf(from(page(P2PMD)), { html: DOC, fileName: "note.pdf" });
    assert.deepEqual(result, { canceled: false, filePath });
    assert.equal((await readFile(filePath, "utf8")).startsWith("%PDF-"), true);
    assert.equal(electron.loads.length, 1);
    assert.equal(electron.loads[0].body, DOC);
    assert.equal(electron.saveDialogs.at(-1).parent, WINDOW);
    assert.equal(electron.saveDialogs.at(-1).options.defaultPath, path.join("/home/me/Downloads", "note.pdf"));
    assert.equal(electron.openWindows, 0);
  });

  it("writes nothing when the person cancels", async () => {
    electron.answer = async () => ({ canceled: true });
    electron.loads.length = 0;
    const windows = electron.windows.length;
    assert.deepEqual(await exportPdf(from(page("peersky://p2p/ai-chat/")), { html: DOC, fileName: "chat.pdf" }), { canceled: true });
    assert.deepEqual(electron.loads, []);
    assert.equal(electron.windows.length, windows);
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

// The print window got the HTML as one data: address. Chromium loads none
// over 2 MB, and with one character more the load never ended: the person
// chose where to save and nothing was written.
describe("the print window", () => {
  const saved = (name) => { const filePath = path.join(out, name); electron.answer = async () => ({ canceled: false, filePath }); return filePath; };
  const reset = () => { electron.loads.length = 0; electron.windows.length = 0; };

  it("gets the HTML at an address made for that export, answered once", async () => {
    reset();
    saved("once.pdf");
    await exportPdf(from(page(P2PMD)), { html: DOC, fileName: "once.pdf" });
    await exportPdf(from(page(P2PMD)), { html: DOC, fileName: "once.pdf" });
    const [first, second] = electron.loads;
    assert.match(first.address, ADDRESS);
    assert.match(second.address, ADDRESS);
    assert.notEqual(first.address, second.address);
    assert.equal(first.status, 200);
    assert.equal(first.headers["content-type"], "text/html; charset=utf-8");
    assert.equal(first.headers["cache-control"], "no-store");
    assert.equal(first.headers["x-content-type-options"], "nosniff");
    // Asked again, by the print window or by any other page: gone.
    const serve = electron.schemes.get("p2pmd-print");
    for (const address of [first.address, second.address, "p2pmd-print://export/", "p2pmd-print://export/" + "0".repeat(64), "p2pmd-print:"]) {
      const again = await serve({ url: address });
      assert.equal(again.status, 404, address);
      assert.equal(await again.text(), "Not found");
    }
  });

  it("is sandboxed with scripts off, and its document may hold no frame, object or script", async () => {
    reset();
    saved("policy.pdf");
    await exportPdf(from(page(P2PMD)), { html: DOC, fileName: "policy.pdf" });
    assert.deepEqual(electron.windows[0].options, { show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
    assert.equal(electron.loads[0].headers["content-security-policy"], PRINT_POLICY);
    const policy = Object.fromEntries(PRINT_POLICY.split("; ").map((part) => part.split(" ")));
    assert.deepEqual(policy, {
      "frame-src": "'none'",
      "child-src": "'none'",
      "object-src": "'none'",
      "script-src": "'none'",
      "form-action": "'none'",
      "base-uri": "'none'"
    });
  });

  // A refresh tag took the window to another page, which was then printed.
  it("stays on its document", async () => {
    reset();
    saved("stay.pdf");
    await exportPdf(from(page(P2PMD)), { html: DOC, fileName: "stay.pdf" });
    const contents = electron.windows[0].webContents;
    for (const leaving of ["will-navigate", "will-redirect"]) {
      let prevented = 0;
      contents.emit(leaving, { preventDefault: () => { prevented++; } }, "http://127.0.0.1:8080/");
      assert.equal(prevented, 1, leaving);
    }
    assert.deepEqual(contents.openHandler({ url: "https://example.com/" }), { action: "deny" });
  });

  it("takes a note far bigger than an address holds, in any script", async () => {
    reset();
    saved("big.pdf");
    const big = `<p>${"नोट 😀 note ".repeat(400000)}</p>`;
    assert.ok(Buffer.byteLength(big) > 5 * 1024 * 1024);
    assert.equal((await exportPdf(from(page(P2PMD)), { html: big, fileName: "big.pdf" })).canceled, false);
    assert.equal(electron.loads[0].body, big);
  });

  // encodeURIComponent threw on half of a character pair, as a title cut
  // short can end in.
  it("takes a title cut in the middle of an emoji", async () => {
    reset();
    saved("cut.pdf");
    await exportPdf(from(page("peersky://p2p/ai-chat/")), { html: "<h1>Trip \ud83c</h1>", fileName: "cut.pdf" });
    assert.equal(electron.loads[0].body, "<h1>Trip �</h1>");
  });

  it("goes on with what has come when a picture never arrives", async () => {
    reset();
    const filePath = saved("slow.pdf");
    const load = electron.load;
    // The document comes, one of its pictures never does.
    electron.load = (contents) => { contents.emit("did-navigate"); return new Promise(() => {}); };
    try {
      // Saved, and said to lack what had not come.
      assert.deepEqual(await exportPdfSoon(from(page(P2PMD)), { html: DOC, fileName: "slow.pdf" }), { canceled: false, filePath, incomplete: true });
      assert.equal(electron.windows[0].webContents.stopped, true);
      assert.equal(electron.openWindows, 0);
    } finally {
      electron.load = load;
    }
  });
});

// An export that made no PDF did nothing the person could see. The page is
// told what happened, and tells them (pdf-export-problem.js).
describe("an export that makes no PDF", () => {
  const quietly = async (run) => {
    const error = console.error;
    const logged = [];
    console.error = (...words) => logged.push(words.join(" "));
    try {
      return [await run(), logged];
    } finally {
      console.error = error;
    }
  };

  it("says a note over the limit is too large, before any dialog", async () => {
    assert.equal(MAX_HTML_BYTES, 64 * 1024 * 1024);
    const dialogs = electron.saveDialogs.length;
    const windows = electron.windows.length;
    const over = "a".repeat(MAX_HTML_BYTES + 1);
    assert.deepEqual(await exportPdf(from(page(P2PMD)), { html: over, fileName: "a.pdf" }), { canceled: false, error: TOO_LARGE });
    // Counted as it is stored, not by its characters.
    const wide = "न".repeat(MAX_HTML_BYTES / 3 + 1);
    assert.ok(wide.length < MAX_HTML_BYTES);
    assert.deepEqual(await exportPdf(from(page(P2PMD)), { html: wide, fileName: "a.pdf" }), { canceled: false, error: TOO_LARGE });
    assert.equal(electron.saveDialogs.length, dialogs);
    assert.equal(electron.windows.length, windows);
    assert.equal(TOO_LARGE, "too-large");
  });

  it("takes a note right at the limit", async () => {
    const load = electron.load;
    // The stand-in reads nothing here: 64 MB twice over is enough.
    electron.load = async (contents) => { contents.emit("did-navigate"); };
    const filePath = path.join(out, "limit.pdf");
    electron.answer = async () => ({ canceled: false, filePath });
    try {
      assert.deepEqual(await exportPdf(from(page(P2PMD)), { html: "a".repeat(MAX_HTML_BYTES), fileName: "limit.pdf" }), { canceled: false, filePath });
    } finally {
      electron.load = load;
    }
  });

  it("says it failed when the document does not load or print, and leaves no window", async () => {
    electron.answer = async () => ({ canceled: false, filePath: path.join(out, "never.pdf") });
    const load = electron.load;
    const print = electron.print;
    try {
      electron.load = async () => { throw new Error("ERR_FAILED (-2) loading a secret path"); };
      const [refused, logged] = await quietly(() => exportPdf(from(page(P2PMD)), { html: DOC, fileName: "never.pdf" }));
      assert.deepEqual(refused, { canceled: false, error: FAILED });
      assert.deepEqual(logged, ["[p2pmd] PDF export failed: Error"]);
      // The address it would have asked for is gone with it.
      electron.load = load;
      electron.print = async () => { throw new TypeError("printing failed"); };
      electron.loads.length = 0;
      assert.deepEqual((await quietly(() => exportPdf(from(page(P2PMD)), { html: DOC, fileName: "never.pdf" })))[0], { canceled: false, error: FAILED });
      assert.equal((await electron.schemes.get("p2pmd-print")({ url: electron.loads[0].address })).status, 404);
      // The document itself never comes.
      electron.print = print;
      electron.load = () => new Promise(() => {});
      assert.deepEqual((await quietly(() => exportPdfSoon(from(page(P2PMD)), { html: DOC, fileName: "never.pdf" })))[0], { canceled: false, error: FAILED });
      assert.equal(electron.openWindows, 0);
      assert.equal(FAILED, "failed");
    } finally {
      electron.load = load;
      electron.print = print;
    }
  });

  it("says it was not saved when the PDF cannot be written there, without the path in the log", async () => {
    const filePath = path.join(out, "no-such-folder", "private-name.pdf");
    electron.answer = async () => ({ canceled: false, filePath });
    const [result, logged] = await quietly(() => exportPdf(from(page(P2PMD)), { html: DOC, fileName: "private-name.pdf" }));
    assert.deepEqual(result, { canceled: false, error: NOT_SAVED });
    assert.deepEqual(logged, ["[p2pmd] PDF not saved: ENOENT"]);
    assert.equal(NOT_SAVED, "not-saved");
    assert.equal(electron.openWindows, 0);
  });
});

describe("what is exported", () => {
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
