import { app, BrowserWindow, dialog, ipcMain } from "electron";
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

// The page's HTML goes to the print window as one data: address, and
// Chromium loads none longer than 2 MB: with one character more the load
// never ends and never fails, so the export hung with its window left
// behind. A long research paper with its 17 pictures inline came to 848 KB
// of HTML and 975 KB as an address when measured, which leaves room for a
// document twice that size.
export const MAX_ADDRESS_LENGTH = 2 * 1024 * 1024;

// The address the print window loads, or null for what is not a document or
// would not load.
export function printAddress(html) {
  if (typeof html !== "string" || html.length > MAX_ADDRESS_LENGTH) return null;
  // Half of a character pair, as a title cut short can end in, has no
  // address form.
  const address = `data:text/html;charset=utf-8,${encodeURIComponent(html.toWellFormed())}`;
  return address.length <= MAX_ADDRESS_LENGTH ? address : null;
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

export function setupP2pmdPdfExportIpc() {
  ipcMain.handle("p2pmd-print-to-pdf", async (event, args) => {
    if (!mayExportPdf(event?.senderFrame)) throw new Error("Forbidden");
    const { html, fileName } = args && typeof args === "object" ? args : {};
    const address = printAddress(html);
    if (address === null || typeof fileName !== "string") throw new Error("Invalid export");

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

    // The HTML comes from the calling page, and the exported document is
    // static, so it renders sandboxed with scripts off.
    const printWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        javascript: false
      }
    });

    try {
      await printWindow.loadURL(address);
      const printOptions = buildPrintOptions(html);
      const pdfBuffer = await printWindow.webContents.printToPDF(printOptions);
      await fs.writeFile(filePath, pdfBuffer);
      return { canceled: false, filePath };
    } finally {
      if (!printWindow.isDestroyed()) {
        printWindow.close();
      }
    }
  });
}
