import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { randomBytes } from "crypto";
import fs from "fs/promises";
import path from "path";

const IEEE_FOOTER_TEMPLATE = `
  <div style="width:100%;padding:0 6mm;box-sizing:border-box;line-height:1;">
    <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:baseline;font-family:'Times New Roman',Times,serif;color:#111111;">
      <div></div>
      <div style="font-size:10pt;text-align:center;"><span class="pageNumber"></span></div>
      <div style="justify-self:end;white-space:nowrap;font-size:8pt;color:#111111;">
        Made by <a href="https://github.com/p2plabsxyz/p2pmd" style="color:#111111;text-decoration:none;">p2pmd</a>
      </div>
    </div>
  </div>
`;

// A research paper's pages from the preview (paper-pages.js) come with
// their margins, page numbers and footer drawn on them: each one fills a
// sheet of A4 as it is.
const PAPER_PAGES_BODY = /<body class="ieee-paper-pages"/;

export function buildPrintOptions(html) {
  const printOptions = {
    printBackground: true,
    preferCSSPageSize: true
  };

  if (typeof html === "string" && PAPER_PAGES_BODY.test(html)) {
    printOptions.pageSize = "A4";
    printOptions.margins = { top: 0, bottom: 0, left: 0, right: 0 };
    return printOptions;
  }

  const isIeeePaper = typeof html === "string" && /class=["'][^"']*\bieee-paper\b/.test(html);
  if (!isIeeePaper) {
    return printOptions;
  }

  printOptions.preferCSSPageSize = false;
  printOptions.pageSize = "A4";
  printOptions.margins = {
    top: 0.75,
    bottom: 0.85,
    left: 0.625,
    right: 0.625
  };
  printOptions.displayHeaderFooter = true;
  printOptions.headerTemplate = '<div style="font-size:0;line-height:0;width:100%;"></div>';
  printOptions.footerTemplate = IEEE_FOOTER_TEMPLATE;
  return printOptions;
}

// Who may export: PeerSky's own P2P apps, the pages under peersky://p2p.
// PeerSky's preload hands printToPdf to those pages and to no other. This
// check holds even if another page ever got hold of the channel: without it
// any page could put a Save dialog on the screen and write a file of its own
// making. The app a page belongs to is its first folder, as in
// peersky://p2p/p2pmd/.
function p2pAppOf(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "peersky:" || url.hostname !== "p2p") return null;
    return url.pathname.split("/")[1] || "";
  } catch {
    return null;
  }
}

// The frame that asks is the tab's own page, or a frame of the same app
// inside it. A P2P app framed by another page, and another site's frame
// inside a P2P app, are refused.
export function mayExportPdf(frame) {
  try {
    const app = p2pAppOf(frame?.url);
    if (app === null) return false;
    for (let above = frame.parent; above; above = above.parent) {
      if (p2pAppOf(above.url) !== app) return false;
    }
    return true;
  } catch {
    // A frame that went away while this ran.
    return false;
  }
}

// The most HTML an export takes, counted as UTF-8. Measured on a note of 14
// photos kept inline, 63.5 MB of HTML: it printed in under 6 seconds, the
// print window took about 220 MB and PeerSky itself about 260 MB more while
// it lasted. Four 11 MB PNGs, 56.5 MB of HTML, took about 300 MB and 230 MB.
export const MAX_HTML_BYTES = 64 * 1024 * 1024;

// What a page is told when an export does not end in a PDF, for it to tell
// the person: the document is over the limit, the PDF could not be made, or
// it could not be written where they chose.
export const TOO_LARGE = "too-large";
export const FAILED = "failed";
export const NOT_SAVED = "not-saved";

// How the print window gets the page's HTML. It used to be one data:
// address, and Chromium loads none longer than 2 MB: with one character more
// the load never ended and never failed, so a note with a few pictures
// inline asked where to save and then wrote nothing. The HTML is now served
// to the print window at an address made for that one export and answered
// once, so its size is not an address's. No other page can read it: the
// address holds 32 random bytes and is gone with the first request.
const PRINT_SCHEME = "p2pmd-print";

// What the printed document may not do, sent with it as its
// Content-Security-Policy. The HTML is the calling page's, but a note or a
// chat holds words from other people and from the web. No frames, objects or
// embeds: one that pointed at a page on this computer or the local network,
// such as http://127.0.0.1, was loaded and printed into the PDF. No scripts
// either, which are off in the window as well. Pictures, styles and fonts
// load as before. A file on this computer was never loaded, and is not now.
export const PRINT_POLICY = "frame-src 'none'; child-src 'none'; object-src 'none'; script-src 'none'; form-action 'none'; base-uri 'none'";

// The documents waiting to be asked for, by the random part of their address.
const waiting = new Map();

function serveOnce(request) {
  const token = request.url.slice(request.url.lastIndexOf("/") + 1);
  const body = waiting.get(token);
  waiting.delete(token);
  if (!body) {
    return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  }
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": PRINT_POLICY,
      "x-content-type-options": "nosniff",
      "cache-control": "no-store"
    }
  });
}

// A picture that never arrives would keep the window loading for good, and
// the export with it. After this long the export goes on with what has come,
// and the page is told the PDF is not complete.
const LOAD_DEADLINE_MS = 60 * 1000;

// Whether the whole document loaded: false when it was cut short.
async function loadDocument(contents, address, deadlineMs) {
  let arrived = false;
  contents.once("did-navigate", () => { arrived = true; });
  const loading = contents.loadURL(address).then(() => true);
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(false), deadlineMs); });
  try {
    if (await Promise.race([loading, late])) return true;
  } finally {
    clearTimeout(timer);
  }
  // Stopping ends the load with an error nobody waits for any more.
  loading.catch(() => {});
  if (!arrived) throw new Error("The document did not load");
  contents.stop();
  return false;
}

// The page's HTML printed in a window nobody sees: the PDF's bytes, and
// whether all of the document had loaded. The HTML comes from the calling
// page and the exported document is static, so it renders sandboxed with
// scripts off, under PRINT_POLICY.
export async function printDocument(html, { loadDeadlineMs = LOAD_DEADLINE_MS } = {}) {
  const printWindow = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      javascript: false
    }
  });
  const contents = printWindow.webContents;
  const token = randomBytes(32).toString("hex");
  try {
    const { protocol } = contents.session;
    if (!protocol.isProtocolHandled(PRINT_SCHEME)) protocol.handle(PRINT_SCHEME, serveOnce);
    // The window stays on its document. A refresh tag in the document took
    // the window to another page, and that page was what got printed.
    contents.on("will-navigate", (navigation) => navigation.preventDefault());
    contents.on("will-redirect", (navigation) => navigation.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    waiting.set(token, Buffer.from(html, "utf8"));
    const complete = await loadDocument(contents, `${PRINT_SCHEME}://export/${token}`, loadDeadlineMs);
    return { pdf: await contents.printToPDF(buildPrintOptions(html)), complete };
  } finally {
    waiting.delete(token);
    if (!printWindow.isDestroyed()) {
      printWindow.close();
    }
  }
}

const MAX_NAME_LENGTH = 120;
const DEFAULT_NAME = "p2pmd-document.pdf";

// The name the Save dialog starts with: the last part of what the page gave,
// never a folder, with no control characters, not too long, and always a PDF.
// Dots and spaces at either end go: a name that starts with a dot is hidden,
// and a title that ends a sentence gave "name..pdf".
export function pdfFileName(fileName) {
  const last = fileName.slice(-1024).split(/[\\/]/).pop().toWellFormed()
    .replace(/[\u0000-\u001f\u007f\ufffd]/g, "");
  const base = Array.from(last.trim().replace(/\.pdf$/i, "")).slice(0, MAX_NAME_LENGTH - 4).join("")
    .replace(/^[. ]+|[. ]+$/g, "");
  return base ? `${base}.pdf` : DEFAULT_NAME;
}

// The windows with a Save dialog of this export up. A second export asked
// for meanwhile is dropped, so dialogs never pile up.
const asking = new WeakSet();

export function setupP2pmdPdfExportIpc({ loadDeadlineMs = LOAD_DEADLINE_MS } = {}) {
  ipcMain.handle("p2pmd-print-to-pdf", async (event, args) => {
    if (!mayExportPdf(event?.senderFrame)) throw new Error("Forbidden");
    const { html, fileName } = args && typeof args === "object" ? args : {};
    if (typeof html !== "string" || typeof fileName !== "string") throw new Error("Invalid export");
    if (html.length > MAX_HTML_BYTES || Buffer.byteLength(html) > MAX_HTML_BYTES) {
      return { canceled: false, error: TOO_LARGE };
    }

    const parentWindow = BrowserWindow.fromWebContents(event.sender);
    const holder = parentWindow || event.sender;
    if (asking.has(holder)) return { canceled: true };
    asking.add(holder);
    let answer;
    try {
      answer = await dialog.showSaveDialog(parentWindow, {
        defaultPath: path.join(app.getPath("downloads"), pdfFileName(fileName)),
        filters: [{ name: "PDF", extensions: ["pdf"] }]
      });
    } finally {
      asking.delete(holder);
    }
    const { canceled, filePath } = answer;
    if (canceled || !filePath) {
      return { canceled: true };
    }

    // The page tells the person what went wrong. The log gets the kind of
    // error only: its message can hold the path they chose.
    let printed;
    try {
      printed = await printDocument(html, { loadDeadlineMs });
    } catch (error) {
      console.error("[p2pmd] PDF export failed:", error?.code || error?.name || "error");
      return { canceled: false, error: FAILED };
    }
    try {
      await fs.writeFile(filePath, printed.pdf);
    } catch (error) {
      console.error("[p2pmd] PDF not saved:", error?.code || error?.name || "error");
      return { canceled: false, error: NOT_SAVED };
    }
    // Saved, but without what had not loaded in time.
    return printed.complete ? { canceled: false, filePath } : { canceled: false, filePath, incomplete: true };
  });
}
