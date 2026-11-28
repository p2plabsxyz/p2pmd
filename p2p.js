import {
  markdownInput,
  markdownPreview,
  slidesPreview,
  viewSlidesButton,
  fullPreviewButton,
  createRoomButton,
  joinForm,
  joinRoomKey,
  privateMode,
  udpMode,
  localHostInput,
  localPortInput,
  setupPage,
  editorPage,
  roomStatus,
  roomKeyLabel,
  roomRoleBadge,
  copyRoomKey,
  peersCount,
  peersLink,
  localUrlLabel,
  exportMenu,
  exportHtmlButton,
  exportPdfButton,
  exportSlidesButton,
  disconnectButton,
  protocolSelect,
  titleInput,
  visibilityControl,
  visibilitySelect,
  publishButton,
  clearDraftButton,
  publishList,
  fetchCidInput,
  fetchButton,
  publicMode,
  newNoteDialog,
  newNoteForm,
  newNoteCancel,
  joinRoomButton,
  pasteRoomKeyButton,
  setupError,
  setupName,
  setupNameRow,
  setupNameForm,
  setupNameInput,
  changeNameButton,
  cancelNameButton,
  roomHistory,
  roomHistorySearch,
  roomHistoryEmpty,
  roomHistoryList,
  roomHistoryPages,
  roomHistoryPrev,
  roomHistoryNext,
  roomHistoryPage,
  hostAwayNotice,
  loadingMessage,
} from "./common.js";
import { slideKeyFor } from "./slide-keys.js";
import { initMarkdown, renderPreview, scheduleRender, showSpinner, renderMarkdown, renderDocument, paperPagesHtml } from "./noteEditor.js";
import { PAPER_PAGES_CSS, PAPER_PRINT_PAGE_CSS } from "./paper-pages.js";
import { NOTE_CSS, NOTE_PAGE_CSS, fitNoteTables } from "./note-styles.js";
import { initToolbar, applySynchronizedLatexMode } from "./toolbar.js";
import { describeP2pmdNote, p2pmdNoteTitle } from "./note-title.js";
import { SETUP_ICONS } from "./setup-icons.js";
import {
  collectRecentNotes,
  filterRecentNotes,
  isPrivateNoteKey,
  RECENT_SEARCH_AFTER,
  pageOfNotes,
  shortNoteKey,
} from "./recent-notes.js";
import { diffTextChange } from "./text-diff.js";
import { lineChangesFromDelta, trimLineAuthors } from "./line-authors.js";
import { compareWithHost } from "./yjs-sync.js";
import { initCursorOverlay, updateCursorOverlay, destroyCursorOverlay,
         setLocalColor, updateLineAuthors } from "./cursorOverlay.js";
import {
  legacyNoteCopyOf,
  legacyNoteCopyPaths,
  noteCopyPath,
  openNoteCopy,
  sealNoteCopy,
} from "./note-copies.js";
import { canonicalNoteKey } from "./notes-transfer.js";
import { fetchBytesWithTimeout } from "./fetch-bytes.js";
import { pdfExportProblem } from "./pdf-export-problem.js";
import {
  normalizePublishVisibility,
  publishDriveRequestUrl,
  PUBLISH_VISIBILITY_HELP,
} from "./publish-target.js";






let sendTimer = null;
let saveTimer = null;
let eventSource = null;
let lastSentContent = "";
let lastSavedContent = "";
let currentRoomUrl = null;
let currentRoomKey = null;
let hyperdriveUrl = null;
let privateHyperdriveUrl = null;
let draftDriveUrl = null;
let lastDraftPayload = null;
let justCreatedRoom = false;
// While Local AI writes into the note, the words show as they come but
// the note itself is still the text it had: { text, shown }. Nothing of the
// half-written answer is sent to peers or saved, and the person cannot type
// into it. Anything else that changes the note ends it.
let aiWriting = null;

let ydoc = null;
let ytext = null;
let ysettings = null;
let ysettingsObserver = null;
let pendingUpdate = null;
let sendUpdateTimer = null;
let flushRetryTimer = null;
let flushRetryCount = 0;
const MAX_FLUSH_RETRIES = 10;
const MEDIA_UPLOAD_TIMEOUT_MS = 30000;
const DRIVE_LOOKUP_TIMEOUT_MS = 10000;
const ROOM_DRIVE_LOOKUP_TIMEOUT_MS = 2000;
const MEDIA_COMPRESS_TIMEOUT_MS = 10000;
let prevText = "";
let isApplyingRemote = false;
let savedYjsState = null; // Save Yjs CRDT state (not just text) for proper merge on reconnect
let hasSyncedLatexModeFromRoom = false;
let currentRole = null;
let reconnectTimer = null;
// A guest writes only while the host is there. The host holds the note, and
// what a guest typed without it reached nobody: it was gone once the host came
// back. So a guest's note is read only until the host's copy is here and the
// room is live, and again whenever the host goes.
let hostReachable = false;
let seededFromHost = false;
let seedingFromHost = false;
let lastSeedAt = 0;
let hostAwayTimer = null;
// The notice waits this long, so a connection that drops and comes straight
// back shows nothing.
const HOST_AWAY_NOTICE_MS = 3000;
// How long a join waits for the note's host. Nobody there used to leave the
// page waiting, then open an empty note that lost what was typed into it.
const HOST_LOOK_MS = 15000;
const NO_HOST_MESSAGE = "Nobody has this note open right now. Try again when its host opens it.";
let isRecoveringYjsState = false;
const MAX_PENDING_UPDATE_BYTES = 2 * 1024 * 1024;
const Y_ORIGIN_REMOTE = "remote-sse";
const Y_ORIGIN_LOCAL = "local-input";

const ROOM_STATE_PREFIX = "p2pmd-room-";
const ROOM_CONTENT_PREFIX = "p2pmd-room-content-";
const ROOM_LINE_ATTR_PREFIX = "p2pmd-room-line-attributions-";
const ROOM_LOCAL_LINE_ATTR_PREFIX = "p2pmd-room-local-line-attributions-";
const PEER_STATUS_PREFIX = "p2pmd-peer-status-";
const PEER_ACTIVITY_PREFIX = "p2pmd-peer-activity-";
const ACTIVE_ROOM_STATUS_KEY = "p2pmd-active-room";
const LAST_ROOM_KEY = "p2pmd-last-room";
const LAST_ROOM_STATE = "p2pmd-last-room-state";
const LATEX_MODE_SYNC_EVENT = "p2pmd:latex-mode-sync";
const ROOM_SETTINGS_MAP_NAME = "settings";
const ROOM_SETTINGS_LATEX_MODE_KEY = "latexModeEnabled";
const DISPLAY_NAME_KEY = "p2pmd-display-name";
const USER_COLOR_KEY = "p2pmd-user-color";
const CLIENT_ID_KEY = "p2pmd-client-id";
const DRAFT_DRIVE_NAME = "p2pmd-drafts";
const MAX_ACTIVITY_ITEMS = 150;
const PRESENCE_THROTTLE_MS = 220;
const TYPING_IDLE_MS = 1200;
const PEER_FALLBACK_NAME_LEN = 8;
const saveDelay = 2000;
let hyperSaveInFlight = false;
let lineAttributionHyperSaveInFlight = false;
let draftSaveInFlight = false;
const draftSnapshotCache = new Map();
// Notes whose copies this session has read or written, so moving old copies
// leaves them alone. And the old copies already deleted this session.
const notesInUse = new Set();
const legacyCopiesDropped = new Set();
let currentPeerList = [];
let peerActivityLog = [];
let presenceSendTimer = null;
let typingResetTimer = null;
let lineAttributionPersistTimer = null;
let isLocalTyping = false;
let lastPresencePayload = "";
const onboardingPage = document.getElementById("onboarding-page");
const onboardingNameInput = document.getElementById("onboarding-name");
const onboardingSubmitButton = document.getElementById("onboard-submit");

function diffLineAttributionMaps(beforeMap, afterMap) {
  const before = normalizeLineAttributions(beforeMap) || {};
  const after = normalizeLineAttributions(afterMap) || {};
  const beforeKeys = new Set(Object.keys(before));
  const afterKeys = new Set(Object.keys(after));
  const added = [];
  const removed = [];
  const changed = [];

  for (const line of afterKeys) {
    if (!beforeKeys.has(line)) {
      added.push(line);
      continue;
    }
    const b = before[line];
    const a = after[line];
    if ((b?.color || "") !== (a?.color || "") || (b?.name || "") !== (a?.name || "")) {
      changed.push(line);
    }
  }
  for (const line of beforeKeys) {
    if (!afterKeys.has(line)) removed.push(line);
  }

  const numericSort = (x, y) => Number(x) - Number(y);
  added.sort(numericSort);
  removed.sort(numericSort);
  changed.sort(numericSort);
  return {
    addedCount: added.length,
    removedCount: removed.length,
    changedCount: changed.length,
    addedPreview: added.slice(0, 12),
    removedPreview: removed.slice(0, 12),
    changedPreview: changed.slice(0, 12)
  };
}

// The page around a note that is exported or published: the note's own
// look is NOTE_CSS, the one the preview has (note-styles.js).
const publishCSS = `
  @font-face {
    font-family: 'FontWithASyntaxHighlighter';
    src: url('browser://theme/fonts/FontWithASyntaxHighlighter-Regular.woff2') format('woff2');
  }
  :root {
    color-scheme: light;
  }
  html,
  body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111111;
  }
  body {
    padding: 2rem;
  }
  ${NOTE_CSS}
  footer.p2pmd-footer {
    margin-top: 2rem;
    font-size: 0.9rem;
    color: #4b5563;
  }
  footer.p2pmd-footer a {
    color: inherit;
  }
`;

let _katexCSSCachePromise = null;
const katexCssUrl = new URL("./lib/katex.min.css", import.meta.url);

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

async function loadKatexCSS() {
  if (_katexCSSCachePromise) return _katexCSSCachePromise;

  _katexCSSCachePromise = (async () => {
    try {
      const resp = await fetch(katexCssUrl);
      if (!resp.ok) return "";

      let css = await resp.text();
      const fontPathMatches = [...css.matchAll(/url\((['"]?)(\.\.\/assets\/fonts\/[^'")?#]+)\1\)/g)];
      const uniqueFontPaths = [...new Set(fontPathMatches.map((match) => match[2]))]
        .filter((fontPath) => fontPath.toLowerCase().endsWith(".woff2"));

      await Promise.all(uniqueFontPaths.map(async (fontPath) => {
        try {
          const fontUrl = new URL(fontPath, katexCssUrl);
          const fontResp = await fetch(fontUrl);
          if (!fontResp.ok) return;

          const extension = fontPath.split(".").pop()?.toLowerCase();
          const mimeType = extension === "woff2"
            ? "font/woff2"
            : extension === "woff"
              ? "font/woff"
              : "font/ttf";
          const base64 = arrayBufferToBase64(await fontResp.arrayBuffer());
          css = css.replaceAll(fontPath, `data:${mimeType};base64,${base64}`);
        } catch (fontError) {
          console.warn("[loadKatexCSS] Failed to inline KaTeX font:", fontPath, fontError);
        }
      }));

      css = css.replace(/,url\(\.\.\/assets\/fonts\/[^)]+\.woff\) format\("woff"\),url\(\.\.\/assets\/fonts\/[^)]+\.ttf\) format\("truetype"\)/g, "");

      return css;
    } catch (err) {
      console.warn("[loadKatexCSS] Failed to load local KaTeX CSS:", err);
      return "";
    }
  })();

  try {
    return await _katexCSSCachePromise;
  } catch (error) {
    _katexCSSCachePromise = null;
    throw error;
  }
}

const ieeePaperCSS = `
  @page {
    size: A4;
    margin: 0.75in 0.625in 1in;
  }
  body.ieee-paper {
    font-family: 'Times New Roman', Times, serif;
    font-size: 10pt;
    line-height: 1.15;
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111111;
  }
  body.ieee-paper .ieee-paper-shell {
    box-sizing: border-box;
    max-width: 210mm;
    margin: 0 auto;
    padding: 0.75in 0.625in 1in;
  }
  body.ieee-paper .ieee-paper-layout {
    display: flex;
    flex-direction: column;
    gap: 0.06in;
  }
  body.ieee-paper .ieee-frontmatter {
    text-align: center;
    margin: 0 0 0.08in;
  }
  body.ieee-paper .ieee-title {
    text-align: center;
    line-height: 1.15;
    margin: 0 0 0.06in;
  }
  body.ieee-paper .ieee-authors {
    max-width: 6.9in;
    margin: 0 auto;
  }
  body.ieee-paper .ieee-authors-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
    gap: 0.06in 0.16in;
    align-items: start;
    justify-content: center;
  }
  body.ieee-paper .ieee-authors-grid.ieee-authors-grid--1 {
    grid-template-columns: minmax(0, 1fr);
    max-width: 3in;
    margin: 0 auto;
  }
  body.ieee-paper .ieee-authors-grid.ieee-authors-grid--2 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    max-width: 5in;
    margin: 0 auto;
  }
  body.ieee-paper .ieee-authors-grid.ieee-authors-grid--3 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  body.ieee-paper .ieee-authors-grid.ieee-authors-grid--4 {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  body.ieee-paper .ieee-author-col {
    min-width: 0;
  }
  body.ieee-paper .ieee-author-col p {
    margin: 0 0 0.04in;
    text-align: center;
    text-indent: 0;
    line-height: 1.2;
  }
  body.ieee-paper .ieee-authors-note {
    margin-top: 0.03in;
    text-align: center;
    line-height: 1.2;
  }
  body.ieee-paper .ieee-columns {
    column-count: 2;
    column-gap: 0.25in;
    column-fill: balance;
    -webkit-column-fill: balance;
    border-top: 1px solid #000000;
    padding-top: 0.08in;
  }
  body.ieee-paper .ieee-columns > * {
    break-inside: auto;
    page-break-inside: auto;
  }
  body.ieee-paper .ieee-columns > :is(figure, table, pre, blockquote, ul, ol) {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  body.ieee-paper .ieee-columns > :is(h1, h2, h3, h4, h5, h6):first-child {
    -webkit-column-span: all;
    column-span: all;
    text-align: center;
    line-height: 1.15;
    margin: 0 0 0.08in;
  }
  body.ieee-paper .ieee-columns > :is(h2, h3, h4, h5, h6) {
    text-align: center;
    margin: 0.14in 0 0.04in;
  }
  /* The list of links a paper cites comes in a block of its own, so its
     heading missed the rule above and printed larger than every other. */
  body.ieee-paper .ieee-columns > div > h2:first-child {
    font-size: 1.17em;
    text-align: center;
    margin: 0.14in 0 0.04in;
  }
  body.ieee-paper .ieee-abstract-block {
    break-inside: avoid;
    margin-bottom: 0.06in;
  }
  body.ieee-paper .ieee-abstract-heading {
    text-align: center;
    margin-bottom: 0.03in;
  }
  body.ieee-paper p {
    margin: 0 0 0.06in;
    text-align: justify;
    text-indent: 0;
  }
  body.ieee-paper a {
    color: #111111;
    text-decoration: none;
  }
  body.ieee-paper a:hover {
    color: #111111;
    text-decoration: underline;
  }
  body.ieee-paper .ieee-columns ul,
  body.ieee-paper .ieee-columns ol,
  body.ieee-paper .ieee-columns pre,
  body.ieee-paper .ieee-columns table,
  body.ieee-paper .ieee-columns blockquote {
    text-indent: 0;
  }
  body.ieee-paper ul,
  body.ieee-paper ol {
    margin: 0 0 0.06in 0.18in;
    padding-left: 0.1in;
  }
  body.ieee-paper table {
    width: 100%;
    border-collapse: collapse;
    font-size: 7pt;
    margin: 0 0 0.12in;
    overflow: hidden;
  }
  /* A paper's column is narrow. A note's room for a date in every cell made
     a table of ten columns run over the next column, so a paper's cells
     take only the width of their longest word. */
  body.ieee-paper th,
  body.ieee-paper td {
    border: 1px solid #9ca3af;
    min-width: 0;
    padding: 2px 4px;
    text-align: left;
  }
  body.ieee-paper th {
    background: #f5f5f5;
  }
  body.ieee-paper figure,
  body.ieee-paper table,
  body.ieee-paper pre,
  body.ieee-paper blockquote {
    break-inside: avoid;
  }
  body.ieee-paper figure,
  body.ieee-paper p:has(> img:only-child) {
    text-align: center;
    margin: 0 0 0.12in;
    text-indent: 0;
  }
  body.ieee-paper figcaption {
    font-size: 8pt;
    text-align: center;
    margin-top: 0.05in;
  }
  body.ieee-paper img {
    max-width: 90%;
    height: auto;
    display: block;
    margin: 0.08in auto;
  }
  body.ieee-paper pre {
    font-family: Menlo, Monaco, Consolas, 'Courier New', monospace;
    font-size: 7pt;
    background: none;
    color: inherit;
    white-space: pre-wrap;
    word-wrap: break-word;
    overflow: hidden;
  }
  body.ieee-paper code {
    font-family: Menlo, Monaco, Consolas, 'Courier New', monospace;
    font-size: 7pt;
    background: none;
    color: inherit;
  }
  body.ieee-paper .ieee-figure-caption {
    font-size: 8pt;
    text-align: center;
    margin-top: 0.04in;
    margin-bottom: 0.08in;
  }
  body.ieee-paper .ieee-reference-list {
    list-style: none;
    padding-left: 0;
    margin-left: 0;
  }
  body.ieee-paper .ieee-reference-list li {
    text-indent: -0.25in;
    padding-left: 0.25in;
    margin-bottom: 0.04in;
  }
  body.ieee-paper p.katex-block {
    text-align: center;
    margin: 0.06in 0;
    overflow: hidden;
    max-width: 100%;
    break-inside: avoid;
  }
  body.ieee-paper p.katex-block .katex-display {
    margin: 0;
  }
  body.ieee-paper p.katex-block .katex {
    font-size: 0.7em;
  }
  @media print {
    body.ieee-paper {
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body.ieee-paper .ieee-columns {
      column-fill: auto;
      -webkit-column-fill: auto;
    }
    body.ieee-paper .ieee-paper-layout {
      display: block;
      gap: 0;
    }
    body.ieee-paper .ieee-paper-shell {
      max-width: none;
      padding: 0;
    }
    body.ieee-paper footer.p2pmd-footer {
      display: none;
    }
  }
`;

// Anything awaited during a drop needs a deadline. A step that neither
// resolves nor rejects leaves the "Uploading..." placeholder sitting in the
// document forever, with nothing to show for it.
function withTimeout(promise, timeoutMs, label) {
  let timer = null;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

function fetchWithTimeout(url, options = {}, timeoutMs = 2000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  const merged = { ...options, signal: controller.signal };
  return fetch(url, merged).finally(() => clearTimeout(id));
}

async function pingServerStatus(localUrl, attempts = 5) {
  let retries = attempts;
  while (retries > 0) {
    try {
      const res = await fetchWithTimeout(`${localUrl}/status`, {}, 1500);
      if (res.ok) return true;
    } catch {}
    retries--;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  return false;
}

function safeLocalStorageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeLocalStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function safeLocalStorageRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch {}
}

function getRoomLineAttributionStorageKey(roomKey) {
  return `${ROOM_LINE_ATTR_PREFIX}${roomKey}`;
}

function getLocalLineAttributionStorageKey(roomKey) {
  return `${ROOM_LOCAL_LINE_ATTR_PREFIX}${roomKey}`;
}

function readRoomLineAttributions(roomKey) {
  const candidates = getRoomKeyCandidates(roomKey);
  if (candidates.length === 0) return {};
  for (const candidate of candidates) {
    const raw = safeLocalStorageGet(getRoomLineAttributionStorageKey(candidate));
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      const normalized = normalizeLineAttributions(parsed?.lineAttributions || parsed);
      if (normalized) return normalized;
    } catch {}
  }
  return {};
}

function clearLocalLineAttributions(roomKey) {
  const candidates = getRoomKeyCandidates(roomKey);
  if (candidates.length === 0) return;
  for (const candidate of candidates) {
    safeLocalStorageRemove(getLocalLineAttributionStorageKey(candidate));
  }
}

function filterLineAttributionsByClientId(lineAttributions, clientId) {
  if (!clientId) return {};
  const normalized = normalizeLineAttributions(lineAttributions);
  if (!normalized) return {};
  const filtered = {};
  for (const [line, info] of Object.entries(normalized)) {
    if ((info?.clientId || "") !== clientId) continue;
    filtered[line] = info;
  }
  return filtered;
}

function persistRoomLineAttributionsNow() {
  if (!currentRoomKey) return;
  const normalizedRoom = normalizeLineAttributions(_roomLineAttributions);
  const normalizedLocal = normalizeLineAttributions(_localLineAttributions);
  const candidates = getRoomKeyCandidates(currentRoomKey);
  for (const candidate of candidates) {
    const roomStorageKey = getRoomLineAttributionStorageKey(candidate);
    if (!normalizedRoom) {
      safeLocalStorageRemove(roomStorageKey);
    } else {
      safeLocalStorageSet(roomStorageKey, JSON.stringify({
        roomKey: currentRoomKey,
        lineAttributions: normalizedRoom,
        updatedAt: Date.now()
      }));
    }

    const localStorageKey = getLocalLineAttributionStorageKey(candidate);
    if (!normalizedLocal) {
      safeLocalStorageRemove(localStorageKey);
      continue;
    }
    safeLocalStorageSet(localStorageKey, JSON.stringify({
      roomKey: currentRoomKey,
      lineAttributions: normalizedLocal,
      updatedAt: Date.now()
    }));
  }
  saveRoomLineAttributionsToHyperdrive(currentRoomKey, normalizedRoom);
}

function scheduleRoomLineAttributionsPersist() {
  if (lineAttributionPersistTimer) clearTimeout(lineAttributionPersistTimer);
  lineAttributionPersistTimer = setTimeout(() => {
    lineAttributionPersistTimer = null;
    persistRoomLineAttributionsNow();
  }, 250);
}

function getLocalLatexMode() {
  return Boolean(window.latexModeEnabled);
}

function applyRemoteLatexMode(enabled) {
  if (typeof enabled !== "boolean") return;
  if (getLocalLatexMode() === enabled) return;
  applySynchronizedLatexMode(enabled);
}

function syncLatexModeFromRoomOnce(enabled) {
  if (currentRole === "host") return;
  if (hasSyncedLatexModeFromRoom) return;
  if (typeof enabled !== "boolean") return;
  applyRemoteLatexMode(enabled);
  hasSyncedLatexModeFromRoom = true;
}

function publishLatexModeToRoomSettings(enabled) {
  if (!ysettings || typeof enabled !== "boolean") return;
  if (ysettings.get(ROOM_SETTINGS_LATEX_MODE_KEY) === enabled) return;
  ysettings.set(ROOM_SETTINGS_LATEX_MODE_KEY, enabled);
}

function buildRandomClientId() {
  try {
    if (window.crypto?.randomUUID) {
      return window.crypto.randomUUID();
    }
  } catch {}
  return `client-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
}

function getOrCreateClientId() {
  const existing = safeLocalStorageGet(CLIENT_ID_KEY);
  if (existing && typeof existing === "string") return existing;
  const next = buildRandomClientId();
  safeLocalStorageSet(CLIENT_ID_KEY, next);
  return next;
}

function normalizeDisplayName(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").slice(0, 32);
}

function getDisplayName() {
  return normalizeDisplayName(safeLocalStorageGet(DISPLAY_NAME_KEY) || "");
}

function saveDisplayName(value) {
  const next = normalizeDisplayName(value);
  if (!next) {
    safeLocalStorageRemove(DISPLAY_NAME_KEY);
    return "";
  }
  safeLocalStorageSet(DISPLAY_NAME_KEY, next);
  getOrCreateLocalPeerColor();
  return next;
}

function hasDisplayName() {
  return !!getDisplayName();
}

function normalizeHexColor(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toUpperCase() : "";
}

function hslToHex(h, s, l) {
  const hue = ((Number(h) % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, Number(s))) / 100;
  const lig = Math.max(0, Math.min(100, Number(l))) / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs((hue / 60) % 2 - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v) => Math.round((v + m) * 255).toString(16).padStart(2, "0").toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function createReadablePeerColor() {
  let hue = Math.floor(Math.random() * 360);
  try {
    if (window.crypto?.getRandomValues) {
      const bytes = new Uint8Array(1);
      window.crypto.getRandomValues(bytes);
      hue = bytes[0] / 255 * 360;
    }
  } catch {}
  return hslToHex(hue, 72, 44);
}

function getOrCreateLocalPeerColor() {
  const existing = normalizeHexColor(safeLocalStorageGet(USER_COLOR_KEY) || "");
  if (existing) return existing;
  const next = createReadablePeerColor();
  safeLocalStorageSet(USER_COLOR_KEY, next);
  return next;
}

function getLocalPeerColor() {
  return normalizeHexColor(safeLocalStorageGet(USER_COLOR_KEY) || "") || getOrCreateLocalPeerColor();
}

function showSetupBootScreen() {
  showSpinner(true);
}

function hideSetupBootScreen() {
  showSpinner(false);
}

function syncOnboardingInput() {
  if (!onboardingNameInput) return;
  onboardingNameInput.value = getDisplayName();
}

function ensureProfileBeforeRoomAction() {
  if (hasDisplayName()) return true;
  setView("onboarding");
  syncOnboardingInput();
  if (onboardingNameInput) onboardingNameInput.focus();
  return false;
}

function truncateIdentifier(value, size = 10) {
  if (!value || typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed.length <= size) return trimmed;
  return `${trimmed.slice(0, size)}...`;
}

function getCursorDetails(text, offset) {
  const safeText = typeof text === "string" ? text : "";
  const safeOffset = Number.isFinite(offset) ? Math.max(0, Math.min(offset, safeText.length)) : 0;
  // Counted in place; splitting the prefix copied everything above the caret
  // on every presence tick.
  let line = 1;
  let lastBreak = -1;
  for (let i = 0; i < safeOffset; i += 1) {
    if (safeText.charCodeAt(i) === 10) {
      line += 1;
      lastBreak = i;
    }
  }
  return {
    offset: safeOffset,
    line,
    column: safeOffset - lastBreak
  };
}

const localClientId = getOrCreateClientId();

// Older builds cached these, which is how a copied profile ended up writing to
// another machine's drive. They are resolved per session now.
safeLocalStorageRemove("p2pmd:hyperdriveUrl");
safeLocalStorageRemove("p2pmd:draftDriveUrl");

const urlParams = new URLSearchParams(window.location.search);
const paramProtocol = urlParams.get("protocol");
const storedProtocol = safeLocalStorageGet("lastProtocol");
const initialProtocol = paramProtocol || storedProtocol || "hyper";
if (protocolSelect) {
  protocolSelect.value = initialProtocol;
}
getOrCreateLocalPeerColor();

function hasMeaningfulContent(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function saveRoomDraft(roomKey, content) {
  if (!roomKey) return;
  const payload = typeof content === "string" ? content : "";
  safeLocalStorageSet(`${ROOM_CONTENT_PREFIX}${roomKey}`, payload);
}

function loadRoomDraft(roomKey) {
  if (!roomKey) return "";
  return safeLocalStorageGet(`${ROOM_CONTENT_PREFIX}${roomKey}`) || "";
}

// A named drive is derived from the local hyper node's own keypair, so it is
// only writable on the machine that made it. Resolve it per session rather
// than remembering the URL: a profile copied to another machine would
// otherwise point that machine at a drive it has no key for, and every write
// comes back 403.
async function resolveDriveUrl(name, timeoutMs = 2000) {
  const response = await fetchWithTimeout(
    `hyper://localhost/?key=${encodeURIComponent(name)}`,
    { method: "POST" },
    timeoutMs
  );
  if (!response.ok) {
    throw new Error(`Failed to generate Hyperdrive key: ${response.statusText}`);
  }
  const url = (await response.text()).trim();
  if (!url.startsWith("hyper://")) {
    throw new Error(`Invalid hyperdrive URL received: ${url}`);
  }
  return url;
}

async function getDraftDriveUrl() {
  if (!draftDriveUrl) {
    draftDriveUrl = await resolveDriveUrl(DRAFT_DRIVE_NAME);
  }
  return draftDriveUrl;
}

function withSlash(url) {
  return url.endsWith("/") ? url : `${url}/`;
}

// This device's own copies of a note, sealed on the drafts drive (see
// note-copies.js): "copy" for the text, "lines" for who wrote which line,
// "draft" for the editor's state.
async function noteCopyUrl(note, kind) {
  return `${withSlash(await getDraftDriveUrl())}${await noteCopyPath(note, kind)}`;
}

// Where a kind of copy was kept before it was sealed: the publish drive for the
// text and line authors, the drafts drive for the draft.
async function legacyCopyDriveUrl(kind) {
  return withSlash(kind === "draft" ? await getDraftDriveUrl() : await getOrCreateHyperdrive(ROOM_DRIVE_LOOKUP_TIMEOUT_MS));
}

// { found, text }, plus failed when the drive answered with an error. A copy
// not moved yet is read from where it was kept before.
async function readNoteCopy(roomKey, kind, timeoutMs = 2000) {
  const note = canonicalNoteKey(roomKey);
  if (!note) return { found: false, text: "" };
  notesInUse.add(note);
  const response = await fetchBytesWithTimeout(await noteCopyUrl(note, kind), timeoutMs);
  if (response.ok) {
    return { found: true, text: await openNoteCopy(note, response.bytes) };
  }
  if (response.status !== 404) return { found: false, text: "", failed: true };
  const legacyDrive = await legacyCopyDriveUrl(kind);
  for (const path of legacyNoteCopyPaths(note, kind)) {
    const legacy = await fetchBytesWithTimeout(`${legacyDrive}${path}`, timeoutMs);
    if (legacy.ok) return { found: true, text: new TextDecoder().decode(legacy.bytes) };
  }
  return { found: false, text: "" };
}

async function writeNoteCopy(roomKey, kind, text, timeoutMs = 5000) {
  const note = canonicalNoteKey(roomKey);
  if (!note) return false;
  notesInUse.add(note);
  const response = await fetchWithTimeout(
    await noteCopyUrl(note, kind),
    {
      method: "PUT",
      body: await sealNoteCopy(note, text),
      headers: { "Content-Type": "application/octet-stream" }
    },
    timeoutMs
  );
  if (!response.ok) return false;
  void dropLegacyNoteCopy(note, kind);
  return true;
}

// Once its sealed copy is in place, what was kept of a note before goes.
async function dropLegacyNoteCopy(note, kind) {
  const id = `${kind} ${note}`;
  if (legacyCopiesDropped.has(id)) return;
  legacyCopiesDropped.add(id);
  try {
    const legacyDrive = await legacyCopyDriveUrl(kind);
    for (const path of legacyNoteCopyPaths(note, kind)) {
      await fetchWithTimeout(`${legacyDrive}${path}`, { method: "DELETE" }, 2000);
    }
  } catch {
    legacyCopiesDropped.delete(id);
  }
}

// Once a session, every copy still kept the old way is sealed onto the drafts
// drive, unless a newer one is there already, and deleted where it was: in
// rooms/ on the publish drive, and the unsealed drafts on the drafts drive. A
// note opened this session is left to its own saves, so an old copy never
// lands on top of a newer one.
async function moveOldNoteCopies() {
  try {
    const publishDrive = withSlash(await getOrCreateHyperdrive(ROOM_DRIVE_LOOKUP_TIMEOUT_MS));
    const draftDrive = withSlash(await getDraftDriveUrl());
    for (const [folder, place] of [[`${publishDrive}rooms/`, "rooms"], [draftDrive, "drafts"]]) {
      for (const name of await listDriveFolder(folder)) {
        const old = legacyNoteCopyOf(name, place);
        if (!old || notesInUse.has(old.key)) continue;
        const oldUrl = `${folder}${name}`;
        const newUrl = await noteCopyUrl(old.key, old.kind);
        if (!(await fetchWithTimeout(newUrl, { method: "HEAD" }, 2000)).ok) {
          const response = await fetchBytesWithTimeout(oldUrl, 3000);
          if (!response.ok) continue;
          const text = new TextDecoder().decode(response.bytes);
          if (notesInUse.has(old.key)) continue;
          const saved = await fetchWithTimeout(
            newUrl,
            {
              method: "PUT",
              body: await sealNoteCopy(old.key, text),
              headers: { "Content-Type": "application/octet-stream" }
            },
            5000
          );
          if (!saved.ok) continue;
        }
        await fetchWithTimeout(oldUrl, { method: "DELETE" }, 2000);
      }
    }
  } catch (error) {
    console.warn("[p2pmd] Could not move old note copies:", error);
  }
}

async function listDriveFolder(url) {
  const response = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, 3000);
  if (!response.ok) return [];
  const names = await response.json();
  return Array.isArray(names) ? names.filter((name) => typeof name === "string") : [];
}

function buildDraftPayload(content) {
  const payload = {
    content: typeof content === "string" ? content : "",
    updatedAt: Date.now(),
    roomKey: currentRoomKey || null
  };
  if (ydoc && window.Y) {
    try {
      payload.yjsState = bytesToBase64(window.Y.encodeStateAsUpdate(ydoc));
    } catch {}
  }
  if (titleInput) payload.title = titleInput.value;
  if (protocolSelect) payload.protocol = protocolSelect.value;
  return payload;
}

async function writeDraft(payload, roomKey) {
  if (!roomKey) return;
  if (!(await writeNoteCopy(roomKey, "draft", JSON.stringify(payload), 2000))) {
    throw new Error("Failed to save draft");
  }
}

async function saveDraft({ force = false } = {}) {
  if (!currentRoomKey) return;
  if (draftSaveInFlight && !force) return;
  try {
    const payload = buildDraftPayload(noteText());
    const serialized = JSON.stringify(payload);
    if (!force && serialized === lastDraftPayload) {
      return;
    }
    draftSaveInFlight = true;
    lastDraftPayload = serialized;
    await writeDraft(payload, currentRoomKey);
  } catch (error) {
    console.error("[saveDraft] Error saving draft:", error);
  } finally {
    draftSaveInFlight = false;
  }
}

async function loadDraftFromHyperdrive(roomKey) {
  let retries = 3;
  while (retries > 0) {
    try {
      const draft = await readNoteCopy(roomKey, "draft", 3000);
      if (draft.failed) {
        retries--;
        if (retries > 0) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          continue;
        }
        return "";
      }
      if (!draft.found) {
        draftSnapshotCache.delete(roomKey);
        return "";
      }
      const data = JSON.parse(draft.text);
      if (!data || data.isCleared) {
        draftSnapshotCache.delete(roomKey);
        return "";
      }
      if (typeof data.title === "string" && titleInput) {
        titleInput.value = data.title;
      }
      if (typeof data.protocol === "string" && protocolSelect && !paramProtocol) {
        protocolSelect.value = data.protocol;
        safeLocalStorageSet("lastProtocol", data.protocol);
        toggleTitleInput();
        updateSelectorURL();
      }
      if (typeof data.content === "string") {
        draftSnapshotCache.set(roomKey, {
          content: data.content,
          updatedAt: Number.isFinite(Number(data.updatedAt)) ? Number(data.updatedAt) : 0,
          yjsState: typeof data.yjsState === "string" ? data.yjsState : null
        });
        lastDraftPayload = JSON.stringify(data);
        return data.content;
      }
      draftSnapshotCache.delete(roomKey);
      return "";
    } catch (error) {
      console.error("[loadDraft] Error loading draft:", error);
      retries--;
      if (retries > 0) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      } else {
        return "";
      }
    }
  }
  return "";
}

// Marked cleared rather than deleted: with no draft at all, a read would fall
// back to one kept from before and bring the text back.
async function clearDraft() {
  if (!currentRoomKey) return;
  try {
    const payload = { isCleared: true, clearedAt: Date.now(), roomKey: currentRoomKey };
    lastDraftPayload = JSON.stringify(payload);
    await writeDraft(payload, currentRoomKey);
  } catch (error) {
    console.error("[clearDraft] Error saving cleared draft:", error);
  }
}

function normalizeHost(value) {
  if (!value || typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    if (trimmed.includes("://")) {
      const parsed = new URL(trimmed);
      return parsed.hostname || "";
    }
  } catch {}
  if (trimmed.includes("/")) {
    return trimmed.split("/")[0] || "";
  }
  if (trimmed.includes(":")) {
    return trimmed.split(":")[0] || "";
  }
  return trimmed;
}

function normalizePort(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function extractPort(value) {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    if (trimmed.includes("://")) {
      const parsed = new URL(trimmed);
      if (parsed.port) return Number(parsed.port);
    }
  } catch {}
  if (trimmed.includes(":")) {
    const parts = trimmed.split(":");
    const port = Number(parts[1]);
    return Number.isFinite(port) ? port : null;
  }
  return null;
}

function parseLocalUrl(value) {
  if (!value || typeof value !== "string") return { host: null, port: null };
  const trimmed = value.trim();
  if (!trimmed) return { host: null, port: null };
  try {
    const parsed = new URL(trimmed);
    return {
      host: parsed.hostname || null,
      port: normalizePort(parsed.port, null)
    };
  } catch {}
  if (trimmed.includes(":")) {
    const [host, port] = trimmed.split(":");
    return { host: host || null, port: normalizePort(port, null) };
  }
  return { host: trimmed, port: null };
}

function parseBooleanParam(value) {
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

function normalizeRoomKey(key) {
  if (!key || typeof key !== "string") return "";
  return key.trim();
}

function getRoomKeyValue(key) {
  const trimmed = normalizeRoomKey(key);
  if (!trimmed) return "";
  return trimmed.startsWith("hs://") ? trimmed.slice(5) : trimmed;
}

function validateRoomKey(key) {
  const baseKey = getRoomKeyValue(key);
  if (baseKey.length < 32) {
    showSetupError("That is not a note key: a key is at least 32 characters long.");
    return false;
  }
  return true;
}

function getRoomKeyCandidates(key) {
  const trimmed = normalizeRoomKey(key);
  if (!trimmed) return [];
  const candidates = new Set([trimmed]);
  if (trimmed.startsWith("hs://")) {
    candidates.add(trimmed.slice(5));
  } else {
    candidates.add(`hs://${trimmed}`);
  }
  return Array.from(candidates).filter(Boolean);
}

function isSameRoomKey(a, b) {
  if (!a || !b) return false;
  const setA = new Set(getRoomKeyCandidates(a));
  for (const candidate of getRoomKeyCandidates(b)) {
    if (setA.has(candidate)) return true;
  }
  return false;
}

function updateRoomUrl(state) {
  const params = new URLSearchParams(window.location.search);
  if (state?.key) {
    params.set("roomKey", normalizeRoomKey(state.key));
    if (state.localUrl) params.set("localUrl", state.localUrl);
    if (typeof state.secure === "boolean") params.set("secure", String(state.secure));
    if (typeof state.udp === "boolean") params.set("udp", String(state.udp));
    if (typeof state.hosted === "boolean") params.set("hosted", String(state.hosted));
    if (typeof state.creator === "boolean") params.set("creator", String(state.creator));
    if (state.host) params.set("host", state.host);
    if (state.port) params.set("port", String(state.port));
  } else {
    params.delete("roomKey");
    params.delete("localUrl");
    params.delete("secure");
    params.delete("udp");
    params.delete("hosted");
    params.delete("creator");
    params.delete("host");
    params.delete("port");
  }
  const base = window.location.pathname + window.location.hash;
  const query = params.toString();
  const nextUrl = query ? `${base}?${query}` : base;
  history.replaceState(null, "", nextUrl);
}

function readRoomStateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const key = normalizeRoomKey(params.get("roomKey") || "");
  if (!key) return null;
  const hosted = parseBooleanParam(params.get("hosted"));
  const creator = parseBooleanParam(params.get("creator"));
  return {
    key,
    localUrl: params.get("localUrl") || "",
    secure: params.get("secure") === "true",
    udp: params.get("udp") === "true",
    ...(hosted === null ? {} : { hosted }),
    ...(creator === null ? {} : { creator }),
    host: params.get("host") || "",
    port: normalizePort(params.get("port"), null)
  };
}

function readRoomStateFromStorage(key) {
  const candidates = getRoomKeyCandidates(key);
  if (candidates.length === 0) return null;
  for (const candidate of candidates) {
    const raw = safeLocalStorageGet(`${ROOM_STATE_PREFIX}${candidate}`);
    if (!raw) continue;
    try {
      return JSON.parse(raw);
    } catch {
      continue;
    }
  }
  return null;
}

function readLastRoomState() {
  const raw = safeLocalStorageGet(LAST_ROOM_STATE);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function normalizeRoomState(state) {
  if (!state || typeof state !== "object") return null;
  const normalized = { ...state };
  if (normalized.hosted === undefined && typeof normalized.isHosted === "boolean") {
    normalized.hosted = normalized.isHosted;
  }
  if (normalized.creator === undefined && normalized.hosted === true) {
    normalized.creator = true;
  }
  return normalized;
}

function resolveRoomState(key) {
  const stored = normalizeRoomState(readRoomStateFromStorage(key));
  if (stored) return stored;
  const last = normalizeRoomState(readLastRoomState());
  if (last?.key && isSameRoomKey(last.key, key)) return last;
  return null;
}

function persistRoomState(state) {
  if (!state?.key) return;
  const normalized = normalizeRoomState(state);
  if (!normalized) return;
  if (!normalized.savedAt) normalized.savedAt = Date.now();
  const payload = JSON.stringify(normalized);
  const candidates = getRoomKeyCandidates(normalized.key);
  for (const candidate of candidates) {
    safeLocalStorageSet(`${ROOM_STATE_PREFIX}${candidate}`, payload);
  }
}

export function scheduleSend() {
  if (!currentRoomUrl) return;
  if (aiHoldsNote()) return;
  if (!canEdit()) {
    // Whatever changed the text while the host is away goes back.
    const kept = ydoc && ytext ? getYTextSnapshot() : lastSentContent;
    if (markdownInput.value !== kept) {
      markdownInput.value = kept;
      scheduleRender();
    }
    return;
  }

  if (!ydoc || !ytext) {
    if (sendTimer) clearTimeout(sendTimer);
    sendTimer = setTimeout(async () => {
      const content = markdownInput.value;
      if (content === lastSentContent) return;
      _attributeCurrentLine();
      updateLineAuthors(_roomLineAttributions);
      lastSentContent = content;
      try {
        await fetch(`${currentRoomUrl}/doc`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content,
            clientId: localClientId,
            role: currentRole || "client",
            name: getDisplayName(),
            latexModeEnabled: getLocalLatexMode(),
            ...getCurrentCursorPayload(),
            lineAttributions: getLineAttributionsPayload()
          })
        });
        schedulePresenceSend();
      } catch {
        updatePeers(0);
      } finally {
        scheduleDraftSave();
      }
    }, 200);
    return;
  }
  if (sendTimer) {
    clearTimeout(sendTimer);
    sendTimer = null;
  }
  const newText = markdownInput.value;
  const oldText = getYTextSnapshot();
  if (newText === oldText) {
    prevText = oldText;
    return;
  }
  // One diff for both the CRDT update and line attribution - each pass is a
  // full-length scan on a long document.
  const caret = markdownInput.selectionStart === markdownInput.selectionEnd ? markdownInput.selectionStart : null;
  const change = diffTextChange(oldText, newText, caret);
  applyTextDiff(ytext, oldText, newText, Y_ORIGIN_LOCAL, change);
  _attributeLocalEditRange(oldText, newText, change);
  updateLineAuthors(_roomLineAttributions);
  prevText = newText;
}

// Current CRDT text without walking the CRDT. The observer fires on every
// local and remote change, so prevText already holds what toString() would
// rebuild - and rebuilding it per keystroke is what made long docs crawl. If
// the lengths ever disagree, fall back to the real read rather than risk
// diffing against a stale baseline.
function getYTextSnapshot() {
  if (!ytext) return prevText;
  if (typeof prevText === "string" && prevText.length === ytext.length) return prevText;
  return ytext.toString();
}


function _attributeCurrentLine() {
  try {
    const text = markdownInput.value || "";
    const offset = markdownInput.selectionStart ?? 0;
    const before = text.slice(0, Math.min(offset, text.length));
    let line = 1;
    for (const ch of before) if (ch === "\n") line++;

    const name  = getDisplayName() || truncateIdentifier(localClientId, PEER_FALLBACK_NAME_LEN);
    const color = currentPeerList.find((p) => p.clientId === localClientId)?.color || _localFallbackColor();
    if (!color) return;
    const entry = { name, color, clientId: localClientId || "", updatedAt: Date.now() };
    _localLineAttributions[String(line)] = entry;
    _roomLineAttributions[String(line)] = entry;
    scheduleRoomLineAttributionsPersist();
  } catch {}
}

function _attributeLocalEditRange(oldText, newText, change = null) {
  try {
    const oldValue = typeof oldText === "string" ? oldText : "";
    const newValue = typeof newText === "string" ? newText : "";
    if (oldValue === newValue) return;

    const { prefixLen, oldSuffix, newSuffix } = change || diffTextChange(oldValue, newValue);

    const deleteLen = oldSuffix - prefixLen;
    const inserted = newValue.slice(prefixLen, newSuffix);
    const deletedSlice = deleteLen > 0 ? oldValue.slice(prefixLen, oldSuffix) : "";
    const deletedLineBreaks = countLineBreaks(deletedSlice);
    const syntheticDelta = [];
    if (prefixLen > 0) syntheticDelta.push({ retain: prefixLen });
    if (deleteLen > 0) syntheticDelta.push({ delete: deleteLen });
    if (inserted) syntheticDelta.push({ insert: inserted });

    if (syntheticDelta.length > 0) {
      const shiftedRoom = shiftLineAttributionsByDelta(_roomLineAttributions, oldValue, syntheticDelta);
      if (shiftedRoom.changed) _roomLineAttributions = shiftedRoom.map;
      const shiftedLocal = shiftLineAttributionsByDelta(_localLineAttributions, oldValue, syntheticDelta);
      if (shiftedLocal.changed) _localLineAttributions = shiftedLocal.map;
    }


    if (deleteLen > 0 && inserted.length === 0 && deletedLineBreaks > 0) {
      updateLineAuthors(_roomLineAttributions);
      return;
    }

    let startLine = lineNumberAtOffset(newValue, prefixLen);
    let touchedLineCount = 1;
    if (inserted.length > 0) {
      const insertionAtLineStart = isOffsetAtLineStart(oldValue, prefixLen);
      const startsWithNewline = inserted.startsWith("\n");
      const endsWithNewline = inserted.endsWith("\n");

      if (!insertionAtLineStart && startsWithNewline) {
        startLine += 1;
      }

      touchedLineCount = countLineBreaks(inserted) + (endsWithNewline ? 0 : 1);
      if (!insertionAtLineStart && startsWithNewline) {
        touchedLineCount -= 1;
      }
      touchedLineCount = Math.max(1, touchedLineCount);
    }
    const endLine = startLine + touchedLineCount - 1;
    attributeLocalLineRange(startLine, endLine);
    trimOwnLineAttributions(newValue);
  } catch {}
}

// Lines past the end of the note stayed in the lists: replacing a long note
// with one line left this person owning lines 2 to 39 for the next ones
// anybody typed.
function trimOwnLineAttributions(text) {
  const lineCount = countLineBreaks(text || "") + 1;
  const local = trimLineAuthors(_localLineAttributions, lineCount);
  if (local.changed) _localLineAttributions = local.map;
  const room = trimLineAuthors(_roomLineAttributions, lineCount);
  if (room.changed) _roomLineAttributions = room.map;
  return local.changed || room.changed;
}

// Local peer's accumulated line attributions, sent via /presence.
let _localLineAttributions = {};
// Room-level accumulated line attributions, preserved even after peers disconnect.
let _roomLineAttributions = {};
// A phone host's record of who wrote each line, sent with its updates. It has
// the people who left, whom the people list no longer names, so their lines
// showed on the phone and not here.
let _documentLineAttributions = {};

function _localFallbackColor() {
  return getLocalPeerColor();
}

function attributeLocalLineRange(startLine, endLine, { reset = false } = {}) {
  const start = Math.max(1, Number(startLine) || 1);
  const end = Math.max(start, Number(endLine) || start);
  const name = getDisplayName() || truncateIdentifier(localClientId, PEER_FALLBACK_NAME_LEN);
  const color = currentPeerList.find((p) => p.clientId === localClientId)?.color || _localFallbackColor();
  if (!color) return;
  const now = Date.now();

  if (reset) {
    _localLineAttributions = {};
    _roomLineAttributions = {};
  }

  for (let line = start; line <= end; line += 1) {
    const lineKey = String(line);
    const entry = {
      name,
      color,
      clientId: localClientId || "",
      updatedAt: now
    };
    _localLineAttributions[lineKey] = entry;
    _roomLineAttributions[lineKey] = entry;
  }

  updateLineAuthors(_roomLineAttributions);
  scheduleRoomLineAttributionsPersist();
}

export function attributeLocalWholeDocument({ reset = false, broadcastPresence = false } = {}) {
  const text = markdownInput.value || "";
  const lineCount = (text.match(/\n/g) || []).length + 1;
  attributeLocalLineRange(1, lineCount, { reset });
  if (broadcastPresence) {
    schedulePresenceSend(true);
  }
}

function mergeLineAttributionsIntoRoom(value, source = "unknown") {
  if (!value || typeof value !== "object") return;
  let changed = false;
  for (const [line, info] of Object.entries(value)) {
    const lineNum = Number(line);
    if (!Number.isFinite(lineNum) || lineNum < 1) continue;
    if (!info || typeof info !== "object" || typeof info.color !== "string") continue;
    const lineKey = String(Math.floor(lineNum));
    const prevValue = _roomLineAttributions[lineKey];
    const incomingUpdatedAt = Number.isFinite(Number(info.updatedAt)) ? Number(info.updatedAt) : 0;
    const incomingClientId = typeof info.clientId === "string" ? info.clientId : "";
    const prevUpdatedAt = Number.isFinite(Number(prevValue?.updatedAt)) ? Number(prevValue.updatedAt) : 0;
    const prevClientId = typeof prevValue?.clientId === "string" ? prevValue.clientId : "";

    if (
      prevValue &&
      compareLineAttributionCandidates(
        { updatedAt: incomingUpdatedAt, clientId: incomingClientId },
        { updatedAt: prevUpdatedAt, clientId: prevClientId }
      ) < 0
    ) {
      continue;
    }

    const incomingName = typeof info.name === "string" ? info.name.trim() : "";
    const colorMatchedPeer = currentPeerList.find((peer) => peer?.color === info.color && peer?.name);
    const resolvedName = incomingName || colorMatchedPeer?.name || prevValue?.name || "";
    const nextValue = {
      name: resolvedName,
      color: info.color,
      clientId: incomingClientId || prevClientId || "",
      updatedAt: incomingUpdatedAt || prevUpdatedAt || 0
    };
    if (
      !prevValue ||
      prevValue.name !== nextValue.name ||
      prevValue.color !== nextValue.color ||
      (prevValue.clientId || "") !== (nextValue.clientId || "") ||
      Number(prevValue.updatedAt || 0) !== Number(nextValue.updatedAt || 0)
    ) {
      _roomLineAttributions[lineKey] = nextValue;
      changed = true;
    }
  }
  if (changed) {
    scheduleRoomLineAttributionsPersist();
  }
}

function refreshRoomAttributionNamesFromPeerList() {
  if (!_roomLineAttributions || typeof _roomLineAttributions !== "object") return;
  const colorToNames = new Map();
  for (const peer of currentPeerList || []) {
    if (!peer || typeof peer.color !== "string") continue;
    const name = typeof peer.name === "string" ? peer.name.trim() : "";
    if (!name) continue;
    if (!colorToNames.has(peer.color)) colorToNames.set(peer.color, new Set());
    colorToNames.get(peer.color).add(name);
  }
  let changed = false;
  for (const [lineKey, info] of Object.entries(_roomLineAttributions)) {
    if (!info || typeof info !== "object" || typeof info.color !== "string") continue;
    const names = colorToNames.get(info.color);
    if (!names || names.size !== 1) continue;
    const [resolvedName] = Array.from(names);
    if (resolvedName && info.name !== resolvedName) {
      _roomLineAttributions[lineKey] = {
        ...info,
        name: resolvedName,
        color: info.color
      };
      changed = true;
    }
  }
  if (changed) {
    updateLineAuthors(_roomLineAttributions);
    scheduleRoomLineAttributionsPersist();
  }
}

function refreshLocalLineAttribution() {
  updateLineAuthors(_roomLineAttributions);
}

function countLineBreaks(value) {
  if (typeof value !== "string" || value.length === 0) return 0;
  let count = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === "\n") count += 1;
  }
  return count;
}

function lineNumberAtOffset(text, offset) {
  const source = typeof text === "string" ? text : "";
  const clamped = Math.max(0, Math.min(Number(offset) || 0, source.length));
  let line = 1;
  for (let i = 0; i < clamped; i += 1) {
    if (source[i] === "\n") line += 1;
  }
  return line;
}

function isOffsetAtLineStart(text, offset) {
  const source = typeof text === "string" ? text : "";
  const clamped = Math.max(0, Math.min(Number(offset) || 0, source.length));
  return clamped === 0 || source[clamped - 1] === "\n";
}

function shiftLineAttributionsAfterLine(
  map,
  afterLineExclusive,
  lineDelta,
  { dropRangeStart = null, dropRangeEnd = null } = {}
) {
  if (!map || typeof map !== "object" || !Number.isFinite(lineDelta) || lineDelta === 0) {
    return { changed: false, map };
  }
  const normalized = normalizeLineAttributions(map) || {};
  const lineNumbers = Object.keys(normalized)
    .map((line) => Number(line))
    .filter((line) => Number.isFinite(line) && line >= 1)
    .sort((a, b) => a - b);

  let changed = false;
  const shifted = {};
  const hasDropRange = Number.isFinite(dropRangeStart) && Number.isFinite(dropRangeEnd) && dropRangeEnd >= dropRangeStart;
  for (const line of lineNumbers) {
    const lineKey = String(line);
    const entry = normalized[lineKey];
    if (hasDropRange && line >= dropRangeStart && line <= dropRangeEnd) {
      changed = true;
      continue;
    }
    const nextLine = line > afterLineExclusive ? line + lineDelta : line;
    if (nextLine !== line) changed = true;
    if (nextLine < 1) {
      changed = true;
      continue;
    }
    const nextLineKey = String(nextLine);
    if (Object.prototype.hasOwnProperty.call(shifted, nextLineKey)) {
      changed = true;
      continue;
    }
    shifted[nextLineKey] = entry;
  }
  return changed ? { changed: true, map: shifted } : { changed: false, map };
}

function shiftLineAttributionsByDelta(map, oldText, delta) {
  if (!map || typeof map !== "object" || !Array.isArray(delta) || delta.length === 0) {
    return { changed: false, map, operations: [] };
  }
  let working = map;
  let changed = false;
  let oldCursor = 0;
  const operations = [];
  const baseText = typeof oldText === "string" ? oldText : "";

  for (const op of delta) {
    if (op && typeof op.retain === "number" && op.retain > 0) {
      oldCursor += op.retain;
      continue;
    }
    if (op && typeof op.insert === "string") {
      const insertedLineBreaks = countLineBreaks(op.insert);
      if (insertedLineBreaks > 0) {
        const anchorLine = lineNumberAtOffset(baseText, oldCursor);
        const afterLineExclusive = isOffsetAtLineStart(baseText, oldCursor)
          ? anchorLine - 1
          : anchorLine;
        const shifted = shiftLineAttributionsAfterLine(working, afterLineExclusive, insertedLineBreaks);
        if (shifted.changed) {
          working = shifted.map;
          changed = true;
          operations.push({
            kind: "insert",
            atOffset: oldCursor,
            afterLineExclusive,
            lineDelta: insertedLineBreaks
          });
        }
      }
      continue;
    }
    if (op && typeof op.delete === "number" && op.delete > 0) {
      const deletedSlice = baseText.slice(oldCursor, Math.min(baseText.length, oldCursor + op.delete));
      const deletedLineBreaks = countLineBreaks(deletedSlice);
      if (deletedLineBreaks > 0) {
        const anchorLine = lineNumberAtOffset(baseText, oldCursor);
      
        const deletedStartLine = isOffsetAtLineStart(baseText, oldCursor)
          ? anchorLine
          : anchorLine + 1;
        const deletedEndLine = deletedStartLine + deletedLineBreaks - 1;
        const shifted = shiftLineAttributionsAfterLine(
          working,
          deletedEndLine,
          -deletedLineBreaks,
          { dropRangeStart: deletedStartLine, dropRangeEnd: deletedEndLine }
        );
        if (shifted.changed) {
          working = shifted.map;
          changed = true;
          operations.push({
            kind: "delete",
            atOffset: oldCursor,
            afterLineExclusive: deletedEndLine,
            removedLines: [deletedStartLine, deletedEndLine],
            lineDelta: -deletedLineBreaks
          });
        }
      }
      oldCursor += op.delete;
    }
  }

  return changed ? { changed: true, map: working, operations } : { changed: false, map, operations: [] };
}

function syncLocalLineAttributionNames() {
  const currentName = getDisplayName() || truncateIdentifier(localClientId, PEER_FALLBACK_NAME_LEN);
  if (!currentName) return;
  let changed = false;
  for (const lineKey of Object.keys(_localLineAttributions || {})) {
    const localInfo = _localLineAttributions[lineKey];
    if (localInfo && localInfo.name !== currentName) {
      _localLineAttributions[lineKey] = {
        ...localInfo,
        name: currentName
      };
      changed = true;
    }
    const roomInfo = _roomLineAttributions[lineKey];
    if (roomInfo && roomInfo.name !== currentName) {
      _roomLineAttributions[lineKey] = {
        ...roomInfo,
        name: currentName
      };
      changed = true;
    }
  }
  if (changed) {
    updateLineAuthors(_roomLineAttributions);
    scheduleRoomLineAttributionsPersist();
  }
}



// Chunked, so a whole-document snapshot isn't built one character at a time.
const BASE64_CHUNK_SIZE = 0x8000;

function bytesToBase64(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < view.length; i += BASE64_CHUNK_SIZE) {
    binary += String.fromCharCode.apply(null, view.subarray(i, i + BASE64_CHUNK_SIZE));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
// Finds the one changed run by trimming the common prefix and suffix. Callers
// derive both the CRDT op and the touched line range from these boundaries.
function applyTextDiff(ytextRef, oldText, newText, origin = null, change = null) {
  if (!ytextRef || oldText === newText) return;
  const { prefixLen, oldSuffix, newSuffix } = change || diffTextChange(oldText, newText);

  const deleteLen = oldSuffix - prefixLen;
  const insertStr = newText.slice(prefixLen, newSuffix);
  ytextRef.doc.transact(() => {
    if (deleteLen > 0) ytextRef.delete(prefixLen, deleteLen);
    if (insertStr)     ytextRef.insert(prefixLen, insertStr);
  }, origin);
}

function getCurrentCursorPayload() {
  const start = Number.isFinite(markdownInput.selectionStart) ? markdownInput.selectionStart : 0;
  const end = Number.isFinite(markdownInput.selectionEnd) ? markdownInput.selectionEnd : start;
  const startPos = getCursorDetails(markdownInput.value || "", start);
  const endPos = getCursorDetails(markdownInput.value || "", end);
  return {
    selectionStart: startPos.offset,
    selectionEnd: endPos.offset,
    cursorLine: startPos.line,
    cursorColumn: startPos.column
  };
}

function buildPresencePayload() {
  syncLocalLineAttributionNames();
  const cursor = getCurrentCursorPayload();
  const lineAttributions = getLineAttributionsPayload();
  return {
    clientId: localClientId,
    role: currentRole || "client",
    name: getDisplayName(),
    color: getLocalPeerColor(),
    latexModeEnabled: getLocalLatexMode(),
    ...cursor,
    isTyping: isLocalTyping,
    lineAttributions
  };
}

function getLineAttributionsPayload() {
  syncLocalLineAttributionNames();
  // Only send lines the local peer actually edited. None is sent as an empty
  // list, so the host stops filing any line under this person.
  return normalizeLineAttributions(_localLineAttributions) || {};
}

function scheduleTypingReset() {
  if (typingResetTimer) clearTimeout(typingResetTimer);
  typingResetTimer = setTimeout(() => {
    isLocalTyping = false;
    sendPresenceNow();
  }, TYPING_IDLE_MS);
}

async function sendPresenceNow(force = false) {
  if (!currentRoomUrl) return;
  const payload = buildPresencePayload();
  const serialized = JSON.stringify(payload);
  if (!force && serialized === lastPresencePayload) return;
  lastPresencePayload = serialized;
  try {
    await fetch(`${currentRoomUrl}/presence`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: serialized
    });
  } catch {}
}

function schedulePresenceSend(force = false) {
  if (presenceSendTimer) clearTimeout(presenceSendTimer);
  presenceSendTimer = setTimeout(() => {
    presenceSendTimer = null;
    sendPresenceNow(force);
  }, force ? 0 : PRESENCE_THROTTLE_MS);
}

async function flushYjsUpdate() {
  if (!pendingUpdate || !currentRoomUrl) return;

  const toSend = pendingUpdate;
  pendingUpdate = null;
  const outgoingLineAttributions = getLineAttributionsPayload();

  try {
    const res = await fetch(`${currentRoomUrl}/doc/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        update: bytesToBase64(toSend),
        clientId: localClientId,
        role: currentRole || "client",
        name: getDisplayName(),
        color: getLocalPeerColor(),
        latexModeEnabled: getLocalLatexMode(),
        ...getCurrentCursorPayload(),
        lineAttributions: outgoingLineAttributions
      })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    // Success - reset retry counter
    flushRetryCount = 0;
    if (flushRetryTimer) {
      clearTimeout(flushRetryTimer);
      flushRetryTimer = null;
    }
  } catch (err) {
    console.warn("[p2pmd] Failed to send Yjs update:", err);

    // Keep unsent changes across transient failures; cap memory growth.
    let merged = pendingUpdate
      ? window.Y.mergeUpdates([toSend, pendingUpdate])
      : toSend;
    if (merged.byteLength > MAX_PENDING_UPDATE_BYTES && ydoc) {
      try {
        merged = window.Y.encodeStateAsUpdate(ydoc);
      } catch {}
    }
    if (merged.byteLength > MAX_PENDING_UPDATE_BYTES) {
      console.warn("[p2pmd] Dropping oversized pending CRDT update buffer");
      pendingUpdate = null;
      flushRetryCount = 0;
    } else {
      pendingUpdate = merged;
    }

    // Retry with exponential backoff, up to MAX_FLUSH_RETRIES
    if (!flushRetryTimer && pendingUpdate && flushRetryCount < MAX_FLUSH_RETRIES) {
      flushRetryCount++;
      const delay = Math.min(1200 * Math.pow(1.5, flushRetryCount - 1), 10000);
      flushRetryTimer = setTimeout(() => {
        flushRetryTimer = null;
        flushYjsUpdate();
      }, delay);
    } else if (flushRetryCount >= MAX_FLUSH_RETRIES) {
      console.error("[p2pmd] Max flush retries reached, dropping pending update");
      pendingUpdate = null;
      flushRetryCount = 0;
    }
    updatePeers(0);
  }
}

function destroyYjs(skipSave = false, clearLineAttributions = true) {
  if (sendTimer) { clearTimeout(sendTimer); sendTimer = null; }
  if (sendUpdateTimer) { clearTimeout(sendUpdateTimer); sendUpdateTimer = null; }
  if (flushRetryTimer) { clearTimeout(flushRetryTimer); flushRetryTimer = null; }
  if (presenceSendTimer) { clearTimeout(presenceSendTimer); presenceSendTimer = null; }
  if (typingResetTimer) { clearTimeout(typingResetTimer); typingResetTimer = null; }
  if (lineAttributionPersistTimer) { clearTimeout(lineAttributionPersistTimer); lineAttributionPersistTimer = null; }
  isLocalTyping = false;
  lastPresencePayload = "";

  // Save CRDT state before destroying for proper reconnect merge
  if (!skipSave && !savedYjsState && ydoc && window.Y) {
    try {
      const stateUpdate = window.Y.encodeStateAsUpdate(ydoc);
      // Limit saved state size to prevent memory issues
      if (stateUpdate.byteLength < MAX_PENDING_UPDATE_BYTES) {
        savedYjsState = bytesToBase64(stateUpdate);
      }
    } catch (e) {
      console.warn("[p2pmd] Failed to save Yjs state:", e);
    }
  }

  pendingUpdate = null;
  if (ysettings && ysettingsObserver) {
    try { ysettings.unobserve(ysettingsObserver); } catch {}
    ysettingsObserver = null;
  }
  if (ydoc) { try { ydoc.destroy(); } catch {} ydoc = null; }
  ytext = null;
  ysettings = null;
  prevText = "";
  isApplyingRemote = false;
  if (clearLineAttributions) {
    _localLineAttributions = {};
    _roomLineAttributions = {};
  }
  destroyCursorOverlay();
}





async function postContentNow() {
  if (!currentRoomUrl) return;
  const content = noteText();
  const outgoingLineAttributions = getLineAttributionsPayload();
  lastSentContent = content;
  try {
    await fetch(`${currentRoomUrl}/doc`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content,
        clientId: localClientId,
        role: currentRole || "client",
        name: getDisplayName(),
        color: getLocalPeerColor(),
        latexModeEnabled: getLocalLatexMode(),
        ...getCurrentCursorPayload(),
        lineAttributions: outgoingLineAttributions
      })
    });
    schedulePresenceSend(true);
    scheduleDraftSave();
  } catch {
    updatePeers(0);
  }
}

async function loadRoomFromHyperdrive(roomKey) {
  try {
    const snapshot = await loadRoomSnapshotFromHyperdrive(roomKey);
    return snapshot.found ? snapshot.content : "";
  } catch {
    return "";
  }
}

// The copy is never kept on the publish drive: see note-copies.js.
async function loadRoomSnapshotFromHyperdrive(roomKey) {
  try {
    // Short timeout: this runs while a room is loading, so a silent hyper node
    // should fail fast rather than hold the join up.
    const copy = await readNoteCopy(roomKey, "copy", 2000);
    return { found: copy.found, content: copy.found ? copy.text : "" };
  } catch {
    return { found: false, content: "" };
  }
}

async function loadRoomLineAttributionsFromHyperdrive(roomKey) {
  try {
    const copy = await readNoteCopy(roomKey, "lines", 2000);
    if (!copy.found) return {};
    const data = JSON.parse(copy.text);
    const normalized = normalizeLineAttributions(data?.lineAttributions || data);
    return normalized || {};
  } catch {
    return {};
  }
}

async function saveRoomToHyperdrive(roomKey, content) {
  if (hyperSaveInFlight) return;
  try {
    if (!roomKey) return;
    const payload = typeof content === "string" ? content : "";
    if (payload === lastSavedContent) return;
    hyperSaveInFlight = true;
    if (await writeNoteCopy(roomKey, "copy", payload)) {
      lastSavedContent = payload;
    }
  } catch {} finally {
    hyperSaveInFlight = false;
  }
}

async function saveRoomLineAttributionsToHyperdrive(roomKey, lineAttributions) {
  if (lineAttributionHyperSaveInFlight) return;
  try {
    if (!roomKey) return;
    const normalized = normalizeLineAttributions(lineAttributions) || {};
    lineAttributionHyperSaveInFlight = true;
    const payload = JSON.stringify({
      roomKey,
      lineAttributions: normalized,
      updatedAt: Date.now()
    });
    await writeNoteCopy(roomKey, "lines", payload);
  } catch {
  } finally {
    lineAttributionHyperSaveInFlight = false;
  }
}

export function scheduleDraftSave() {
  if (!currentRoomKey) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const payload = noteText();
    saveRoomDraft(currentRoomKey, payload);
    saveRoomToHyperdrive(currentRoomKey, payload);
    saveDraft();
  }, saveDelay);
}

function updatePeers(count) {
  const safeCount = Number.isFinite(count) ? Math.max(0, count) : 0;
  peersCount.textContent = String(safeCount);
  if (peersLink) {
    const total = Array.isArray(currentPeerList) ? currentPeerList.length : 0;
    peersLink.title = total > 0 ? `${safeCount} remote peers, ${total} total participants` : `${safeCount} remote peers`;
  }
}

function normalizePeerRole(role) {
  if (role === "host") return "host";
  if (role === "client") return "client";
  return "viewer";
}

function normalizePeerName(name, fallback) {
  const normalized = normalizeDisplayName(name);
  return normalized || fallback;
}

function normalizePeerList(peerList) {
  if (!Array.isArray(peerList)) return [];
  return peerList
    .map((peer) => {
      if (!peer || typeof peer !== "object") return null;
      const role = normalizePeerRole(peer.role);
      const id = Number.isFinite(Number(peer.id)) ? Number(peer.id) : null;
      const clientId = typeof peer.clientId === "string" ? peer.clientId : "";
      const fallbackName = id ? `Peer #${id}` : `Peer ${truncateIdentifier(clientId || "unknown", PEER_FALLBACK_NAME_LEN)}`;
      return {
        id,
        role,
        clientId,
        color: typeof peer.color === "string" ? peer.color : "",
        name: normalizePeerName(peer.name, fallbackName),
        latexModeEnabled: typeof peer.latexModeEnabled === "boolean" ? peer.latexModeEnabled : null,
        isTyping: peer.isTyping === true,
        cursorLine: Number.isFinite(Number(peer.cursorLine)) ? Number(peer.cursorLine) : null,
        cursorColumn: Number.isFinite(Number(peer.cursorColumn)) ? Number(peer.cursorColumn) : null,
        lineAttributions: normalizeLineAttributions(peer.lineAttributions),
        updatedAt: Number.isFinite(Number(peer.updatedAt)) ? Number(peer.updatedAt) : Date.now(),
        joinedAt: Number.isFinite(Number(peer.joinedAt)) ? Number(peer.joinedAt) : Date.now()
      };
    })
    .filter(Boolean);
}

function normalizeLineAttributions(value) {
  if (!value || typeof value !== "object") return null;
  const normalized = {};
  for (const [line, info] of Object.entries(value)) {
    const lineNum = Number(line);
    if (!Number.isFinite(lineNum) || lineNum < 1) continue;
    if (!info || typeof info !== "object" || typeof info.color !== "string") continue;
    normalized[String(Math.floor(lineNum))] = {
      name: typeof info.name === "string" ? info.name : "",
      color: info.color,
      clientId: typeof info.clientId === "string" ? info.clientId : "",
      updatedAt: Number.isFinite(Number(info.updatedAt)) ? Number(info.updatedAt) : 0
    };
  }
  return Object.keys(normalized).length > 0 ? normalized : null;
}

function compareLineAttributionCandidates(a, b) {
  const aUpdatedAt = Number.isFinite(Number(a?.updatedAt)) ? Number(a.updatedAt) : 0;
  const bUpdatedAt = Number.isFinite(Number(b?.updatedAt)) ? Number(b.updatedAt) : 0;
  if (aUpdatedAt !== bUpdatedAt) return aUpdatedAt - bUpdatedAt;

  const aClientId = typeof a?.clientId === "string" ? a.clientId : "";
  const bClientId = typeof b?.clientId === "string" ? b.clientId : "";
  if (aClientId === bClientId) return 0;
  // Plain order, as on the phone: localeCompare could order the same two
  // differently on another device.
  return aClientId > bClientId ? 1 : -1;
}

function buildPeersPageHref(key = currentRoomKey, localUrl = currentRoomUrl) {
  const params = new URLSearchParams();
  if (key) params.set("roomKey", key);
  if (localUrl) params.set("localUrl", localUrl);
  if (currentRole) params.set("role", currentRole);
  params.set("clientId", localClientId);
  const query = params.toString();
  return query ? `./peers.html?${query}` : "./peers.html";
}

function updatePeersLink(key = currentRoomKey, localUrl = currentRoomUrl) {
  if (!peersLink) return;
  peersLink.href = buildPeersPageHref(key, localUrl);
}

function setRoleBadge(role = currentRole) {
  if (!roomRoleBadge) return;
  const normalizedRole = normalizePeerRole(role || "client");
  roomRoleBadge.textContent = normalizedRole;
  roomRoleBadge.classList.remove("host", "client", "viewer", "hidden");
  roomRoleBadge.classList.add(normalizedRole);
}

function getPeerStatusStorageKey(roomKey) {
  return `${PEER_STATUS_PREFIX}${roomKey}`;
}

function getPeerActivityStorageKey(roomKey) {
  return `${PEER_ACTIVITY_PREFIX}${roomKey}`;
}

function persistPeerStatusSnapshot() {
  if (!currentRoomKey) return;
  const payload = {
    roomKey: currentRoomKey,
    localUrl: currentRoomUrl,
    role: currentRole,
    clientId: localClientId,
    peers: currentPeerList,
    updatedAt: Date.now()
  };
  const serialized = JSON.stringify(payload);
  safeLocalStorageSet(getPeerStatusStorageKey(currentRoomKey), serialized);
  safeLocalStorageSet(ACTIVE_ROOM_STATUS_KEY, serialized);
}

function persistPeerActivitySnapshot() {
  if (!currentRoomKey) return;
  const payload = {
    roomKey: currentRoomKey,
    localUrl: currentRoomUrl,
    role: currentRole,
    clientId: localClientId,
    activity: peerActivityLog,
    updatedAt: Date.now()
  };
  safeLocalStorageSet(getPeerActivityStorageKey(currentRoomKey), JSON.stringify(payload));
}

function setPeerList(peerList) {
  currentPeerList = normalizePeerList(peerList);
  // Resolve attribution conflicts deterministically per line.
  // Imp : peer-list payloads are incremental and can be temporarily
  // incomplete per client so never replace the whole room map from only the
  // latest peer snapshot merge winners into the existing room map.
  const winningAttributionsByLine = new Map();
  for (const peer of currentPeerList) {
    if (!peer) continue;
    const peerId = typeof peer.clientId === "string" ? peer.clientId : "";
    const normalizedPeerAttributions = normalizeLineAttributions(peer.lineAttributions) || {};
    for (const [line, info] of Object.entries(normalizedPeerAttributions)) {
      if (!info || typeof info !== "object" || typeof info.color !== "string") continue;
      // A line's own edit time, as the phone reads it. The person's last
      // presence made every line they ever had look new.
      const candidate = {
        clientId: typeof info.clientId === "string" && info.clientId ? info.clientId : peerId,
        updatedAt: Number.isFinite(Number(info.updatedAt)) ? Number(info.updatedAt) : 0,
        name: typeof info.name === "string" ? info.name : "",
        color: info.color
      };
      const existing = winningAttributionsByLine.get(line);
      if (!existing || compareLineAttributionCandidates(candidate, existing) > 0) {
        winningAttributionsByLine.set(line, candidate);
      }
    }
  }

  // Lines of people who left, from a phone host's record; anyone here who
  // claims a line has the newer edit.
  for (const [line, info] of Object.entries(_documentLineAttributions)) {
    if (!info || typeof info !== "object" || typeof info.color !== "string") continue;
    const candidate = {
      clientId: typeof info.clientId === "string" ? info.clientId : "",
      updatedAt: Number.isFinite(Number(info.updatedAt)) ? Number(info.updatedAt) : 0,
      name: typeof info.name === "string" ? info.name : "",
      color: info.color
    };
    const existing = winningAttributionsByLine.get(line);
    if (!existing || compareLineAttributionCandidates(candidate, existing) > 0) {
      winningAttributionsByLine.set(line, candidate);
    }
  }

  // Always include the local authoritative map so recent local edits don't get
  // temporarily dropped while peer-list propagation catches up.
  const normalizedLocalAttributions = normalizeLineAttributions(_localLineAttributions) || {};
  for (const [line, info] of Object.entries(normalizedLocalAttributions)) {
    if (!info || typeof info !== "object" || typeof info.color !== "string") continue;
    const candidate = {
      clientId: typeof info.clientId === "string" && info.clientId ? info.clientId : localClientId,
      updatedAt: Number.isFinite(Number(info.updatedAt)) ? Number(info.updatedAt) : 0,
      name: typeof info.name === "string" ? info.name : "",
      color: info.color
    };
    const existing = winningAttributionsByLine.get(line);
    if (!existing || compareLineAttributionCandidates(candidate, existing) > 0) {
      winningAttributionsByLine.set(line, candidate);
    }
  }

  const mergedRoomAttributions = normalizeLineAttributions(_roomLineAttributions) || {};
  let roomChanged = false;
  // Everyone here sends all of their own lines, so a line kept under someone
  // here that they no longer send is not theirs any more. Kept, it showed here
  // and not on the devices that never had it.
  const ownersHere = new Map([[localClientId, _localLineAttributions || {}]]);
  for (const peer of currentPeerList) {
    if (!peer?.clientId || !peer.lineAttributions || peer.clientId === localClientId) continue;
    ownersHere.set(peer.clientId, normalizeLineAttributions(peer.lineAttributions) || {});
  }
  for (const [lineKey, info] of Object.entries(mergedRoomAttributions)) {
    const theirs = info?.clientId ? ownersHere.get(info.clientId) : null;
    if (theirs && !theirs[lineKey]) {
      delete mergedRoomAttributions[lineKey];
      roomChanged = true;
    }
  }
  const sortedWinningLines = Array.from(winningAttributionsByLine.keys()).sort((a, b) => Number(a) - Number(b));
  for (const lineKey of sortedWinningLines) {
    const winner = winningAttributionsByLine.get(lineKey);
    const nextValue = {
      name: winner?.name || "",
      color: winner?.color || "",
      clientId: winner?.clientId || "",
      updatedAt: Number.isFinite(Number(winner?.updatedAt)) ? Number(winner.updatedAt) : 0
    };
    const prevValue = mergedRoomAttributions[lineKey];
    const shouldReplace =
      !prevValue ||
      compareLineAttributionCandidates(nextValue, prevValue) >= 0 ||
      prevValue.name !== nextValue.name ||
      prevValue.color !== nextValue.color;
    if (!shouldReplace) continue;
    if (
      !prevValue ||
      prevValue.name !== nextValue.name ||
      prevValue.color !== nextValue.color ||
      (prevValue.clientId || "") !== (nextValue.clientId || "") ||
      Number(prevValue.updatedAt || 0) !== Number(nextValue.updatedAt || 0)
    ) {
      mergedRoomAttributions[lineKey] = nextValue;
      roomChanged = true;
    }
  }

  if (roomChanged) {
    const roomDiff = diffLineAttributionMaps(_roomLineAttributions, mergedRoomAttributions);
    _roomLineAttributions = mergedRoomAttributions;
    if (roomDiff.addedCount || roomDiff.removedCount || roomDiff.changedCount) {
      scheduleRoomLineAttributionsPersist();
    }
  }

  refreshRoomAttributionNamesFromPeerList();
  const hostWithLatexMode = currentPeerList.find(
    (peer) => peer?.role === "host" && typeof peer.latexModeEnabled === "boolean"
  );
  if (hostWithLatexMode) {
    syncLatexModeFromRoomOnce(hostWithLatexMode.latexModeEnabled);
  }
  persistPeerStatusSnapshot();
  if (peersCount.textContent === "0") {
    let estimatedRemote = currentPeerList.length;
    if (currentPeerList.some((peer) => peer.clientId && peer.clientId === localClientId)) {
      estimatedRemote -= 1;
    }
    if (estimatedRemote > 0) {
      updatePeers(estimatedRemote);
    }
  }
  updateCursorOverlay(currentPeerList);
  updateLineAuthors(_roomLineAttributions);

  const self = currentPeerList.find((p) => p.clientId === localClientId);
  if (self?.color) setLocalColor(self.color);
}



function addPeerActivity(entry) {
  if (!entry || typeof entry !== "object") return;
  const item = {
    id: Number.isFinite(Number(entry.id)) ? Number(entry.id) : Date.now(),
    type: typeof entry.type === "string" ? entry.type : "event",
    message: typeof entry.message === "string" ? entry.message : "",
    role: normalizePeerRole(entry.role || "client"),
    name: normalizePeerName(entry.name, "Peer"),
    clientId: typeof entry.clientId === "string" ? entry.clientId : "",
    timestamp: Number.isFinite(Number(entry.timestamp)) ? Number(entry.timestamp) : Date.now()
  };
  const dedupeKey = `${item.id}:${item.type}:${item.clientId}:${item.timestamp}`;
  if (peerActivityLog.some((log) => `${log.id}:${log.type}:${log.clientId}:${log.timestamp}` === dedupeKey)) {
    return;
  }
  peerActivityLog.unshift(item);
  if (peerActivityLog.length > MAX_ACTIVITY_ITEMS) {
    peerActivityLog.length = MAX_ACTIVITY_ITEMS;
  }
  persistPeerActivitySnapshot();
}

function updateRoomStatus({ key, localUrl }) {
  roomKeyLabel.textContent = key || "";
  localUrlLabel.textContent = localUrl || "";
  if (localUrl) {
    localUrlLabel.href = localUrl;
  } else {
    localUrlLabel.removeAttribute("href");
  }
  updatePeersLink(key, localUrl);
  setRoleBadge(currentRole || "client");
  safeLocalStorageSet(ACTIVE_ROOM_STATUS_KEY, JSON.stringify({
    roomKey: key || null,
    localUrl: localUrl || null,
    role: currentRole || null,
    clientId: localClientId,
    updatedAt: Date.now()
  }));
  roomStatus.classList.remove("hidden");
  setView("editor");
  announceNote();
}

// The note open now, as its canonical key, for what keeps things per note
// (Local AI's runs and memory). "" on the start screen.
export function currentNoteKey() {
  return currentRoomKey ? canonicalNoteKey(currentRoomKey) || currentRoomKey : "";
}

// Said each time the note changes, opened or left, so nothing of one note
// stays on screen in another.
function announceNote() {
  document.dispatchEvent(new CustomEvent("p2pmd:note", { detail: { key: currentNoteKey() } }));
}

// The slide the caret is in, shown, as a click in the note does.
export function showSlideAtCaret() {
  if (!isSlideMode) return false;
  const slideIndex = getCursorSlideIndex();
  if (slideIndex < slidesData.length) showInlineSlide(slideIndex);
  return true;
}

function canEdit() {
  return !currentRoomUrl || currentRole === "host" || (hostReachable && seededFromHost);
}

// Whether Local AI still holds the note. A note that shows anything
// but its words was changed by something else: a peer, a fetch, Clear.
// That is the note now, and the hold ends.
function aiHoldsNote() {
  if (!aiWriting) return false;
  if (markdownInput.value === aiWriting.shown) return true;
  aiWriting = null;
  updateEditable();
  return false;
}

// The note as it is to peers and drafts: what it held before Local AI
// began, while its words are still coming.
function noteText() {
  return aiHoldsNote() ? aiWriting.text : markdownInput.value || "";
}

export function startAiWriting() {
  aiWriting = { text: markdownInput.value, shown: markdownInput.value };
  updateEditable();
}

// The answer so far, into the note. False once something else changed it.
export function showAiText(text) {
  if (!aiHoldsNote()) return false;
  markdownInput.value = text;
  aiWriting.shown = markdownInput.value;
  return true;
}

// The note back as it was, unless something else changed it meanwhile.
// Says which: kept is false when the note is not Local AI's to put
// back.
export function endAiWriting() {
  const held = aiHoldsNote() ? aiWriting : null;
  aiWriting = null;
  if (held) markdownInput.value = held.text;
  updateEditable();
  return { kept: !!held, text: held ? held.text : markdownInput.value };
}

function updateEditable() {
  const editable = canEdit();
  markdownInput.readOnly = !editable || !!aiWriting;
  editorPage?.classList.toggle("host-away", !editable);
}

function setHostAway(away) {
  if (!away) {
    if (hostAwayTimer) {
      clearTimeout(hostAwayTimer);
      hostAwayTimer = null;
    }
    hostAwayNotice?.classList.add("hidden");
    return;
  }
  // The stream is tried again every two seconds while the host is gone, and
  // each failure lands here. Starting the wait over each time meant the three
  // seconds never ran out and the notice never showed.
  if (hostAwayTimer || !hostAwayNotice?.classList.contains("hidden")) return;
  hostAwayTimer = setTimeout(() => {
    hostAwayTimer = null;
    if (!canEdit()) hostAwayNotice?.classList.remove("hidden");
  }, HOST_AWAY_NOTICE_MS);
}

// The host's copy, taken whole, for a guest that has none yet or whose copy
// no longer shares a history with the host's. A guest cannot write without
// the host, so there is nothing of its own to keep. At most every few
// seconds, in case the host answers the stream but not the note.
async function seedFromHost() {
  if (seedingFromHost || !currentRoomUrl || currentRole === "host") return;
  const wait = lastSeedAt + 5000 - Date.now();
  if (wait > 0) {
    setTimeout(() => {
      if (hostReachable && !seededFromHost) void seedFromHost();
    }, wait);
    return;
  }
  seedingFromHost = true;
  lastSeedAt = Date.now();
  try {
    pendingUpdate = null;
    await connectToRoom(currentRoomUrl, currentRole || "client");
  } finally {
    seedingFromHost = false;
  }
}

let isSyncingWithHost = false;

// See yjs-sync.js: on every connection, take what the host has and send what
// it lacks, so a host restarted from an older save catches up instead of
// splitting the note.
async function syncYjsWithHost() {
  if (isSyncingWithHost || !currentRoomUrl || !ydoc || !window.Y) return;
  isSyncingWithHost = true;
  try {
    const response = await fetchWithTimeout(`${currentRoomUrl}/doc/yjsstate`, {}, 3000);
    if (!response.ok) return;
    const data = await response.json();
    if (typeof data.yjsState !== "string") return;
    const hostState = base64ToBytes(data.yjsState);
    const { shared, missing } = compareWithHost(window.Y, ydoc, hostState);
    if (!shared) {
      if (currentRole !== "host") {
        seededFromHost = false;
        updateEditable();
        void seedFromHost();
      }
      return;
    }
    try {
      isApplyingRemote = true;
      window.Y.applyUpdate(ydoc, hostState, Y_ORIGIN_REMOTE);
      prevText = ytext ? ytext.toString() : prevText;
    } finally {
      isApplyingRemote = false;
    }
    if (missing) pendingUpdate = pendingUpdate ? window.Y.mergeUpdates([pendingUpdate, missing]) : missing;
  } catch {} finally {
    isSyncingWithHost = false;
  }
  if (pendingUpdate) flushYjsUpdate();
}

async function recoverYjsStateFromServer() {
  if (isRecoveringYjsState || !currentRoomUrl || !ydoc || !window.Y) return;
  isRecoveringYjsState = true;
  try {
    const response = await fetchWithTimeout(`${currentRoomUrl}/doc/yjsstate`, {}, 3000);
    if (!response.ok) return;
    const data = await response.json();
    if (typeof data.yjsState !== "string") return;
    try {
      isApplyingRemote = true;
      window.Y.applyUpdate(ydoc, base64ToBytes(data.yjsState), Y_ORIGIN_REMOTE);
      const recovered = ytext ? ytext.toString() : "";
      prevText = recovered;
      if (recovered !== markdownInput.value) {
        markdownInput.value = recovered;
        renderPreview();
        scheduleDraftSave();
      }
    } finally {
      isApplyingRemote = false;
    }
  } catch {} finally {
    isRecoveringYjsState = false;
  }
}

function connectSseChannel(localUrl, role) {
  if (!localUrl) return;
  if (eventSource) {
    try { eventSource.close(); } catch {}
    eventSource = null;
  }

  try {
    const sseParams = new URLSearchParams();
    sseParams.set("role", normalizePeerRole(role || "client"));
    sseParams.set("clientId", localClientId);
    sseParams.set("color", getLocalPeerColor());
    const displayName = getDisplayName();
    if (displayName) sseParams.set("name", displayName);
    eventSource = new EventSource(`${localUrl}/events?${sseParams.toString()}`);

    eventSource.addEventListener("yjsupdate", (event) => {
      if (!ydoc) return;
      try {
        isApplyingRemote = true;
        window.Y.applyUpdate(ydoc, base64ToBytes(event.data), Y_ORIGIN_REMOTE);
        prevText = ytext.toString();
      } catch (e) {
        console.warn("[p2pmd] Failed to apply yjsupdate:", e);
        recoverYjsStateFromServer();
      } finally {
        isApplyingRemote = false;
      }
    });

    eventSource.addEventListener("update", (event) => {
      try {
        const data = JSON.parse(event.data || "{}");
        if (data.lineAttributions && typeof data.lineAttributions === "object") {
          _documentLineAttributions = normalizeLineAttributions(data.lineAttributions) || {};
        }
        if (ydoc) return;
        if (typeof data.latexModeEnabled === "boolean") {
          syncLatexModeFromRoomOnce(data.latexModeEnabled);
        }
        const incoming = typeof data.content === "string" ? data.content : "";
        if (incoming === markdownInput.value) return;
        const isFocused = document.activeElement === markdownInput;
        const start = markdownInput.selectionStart;
        const end = markdownInput.selectionEnd;
        markdownInput.value = incoming;
        lastSentContent = incoming;
        if (isFocused && start !== null && end !== null) {
          const newStart = Math.min(start, incoming.length);
          const newEnd = Math.min(end, incoming.length);
          markdownInput.setSelectionRange(newStart, newEnd);
        }
        // A typing peer sends a stream of these; debounce like local input.
        scheduleRender();
        scheduleDraftSave();
      } catch {}
    });

    eventSource.addEventListener("peerlist", (event) => {
      try {
        const nextPeerList = JSON.parse(event.data || "[]");
        setPeerList(nextPeerList);
      } catch {}
    });

    eventSource.addEventListener("activity", (event) => {
      try {
        const payload = JSON.parse(event.data || "{}");
        if (Array.isArray(payload)) {
          payload.slice().reverse().forEach((item) => addPeerActivity(item));
          return;
        }
        addPeerActivity(payload);
      } catch {}
    });

    eventSource.addEventListener("peers", (event) => {
      let nextCount = Number(event.data);
      if (!Number.isFinite(nextCount)) {
        try {
          const payload = JSON.parse(event.data || "{}");
          if (Number.isFinite(Number(payload?.count))) {
            nextCount = Number(payload.count);
          } else if (Number.isFinite(Number(payload?.peers))) {
            nextCount = Number(payload.peers);
          }
        } catch {}
      }
      updatePeers(Number.isFinite(nextCount) ? nextCount : 0);
    });

    eventSource.onopen = () => {
      hostReachable = true;
      if (currentRole === "host" || seededFromHost) void syncYjsWithHost();
      else void seedFromHost();
      updateEditable();
      if (canEdit()) setHostAway(false);
      sendPresenceNow(true);
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    eventSource.onerror = () => {
      updatePeers(0);
      setPeerList([]);
      if (currentRole !== "host") {
        hostReachable = false;
        updateEditable();
        setHostAway(true);
      }
      if (eventSource) {
        try { eventSource.close(); } catch {}
        eventSource = null;
      }
      // Reconnect SSE without destroying Y.Doc (preserves local state)
      if (reconnectTimer) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!currentRoomUrl) return;
        connectSseChannel(currentRoomUrl, currentRole || role || "client");
        if (pendingUpdate) flushYjsUpdate();
      }, 2000);
    };
  } catch {
    updatePeers(0);
  }
}

async function connectToRoom(localUrl, role = "client") {
  currentRoomUrl = localUrl;
  currentRole = normalizePeerRole(role || "client");
  hasSyncedLatexModeFromRoom = false;
  hostReachable = false;
  seededFromHost = false;
  updateEditable();
  const cachedRoomLineAttributions = readRoomLineAttributions(currentRoomKey);
  let restoredRoomLineAttributions = cachedRoomLineAttributions;
  if (
    currentRoomKey &&
    (!restoredRoomLineAttributions || Object.keys(restoredRoomLineAttributions).length === 0)
  ) {
    const remoteLineAttributions = await loadRoomLineAttributionsFromHyperdrive(currentRoomKey);
    if (remoteLineAttributions && Object.keys(remoteLineAttributions).length > 0) {
      restoredRoomLineAttributions = remoteLineAttributions;
    }
  }
  _roomLineAttributions = restoredRoomLineAttributions || {};
  _documentLineAttributions = {};

  _localLineAttributions = filterLineAttributionsByClientId(_roomLineAttributions, localClientId);
  clearLocalLineAttributions(currentRoomKey);
  persistRoomLineAttributionsNow();
  updateLineAuthors(_roomLineAttributions);
  currentPeerList = [];
  peerActivityLog = [];
  updatePeers(0);
  updatePeersLink(currentRoomKey, localUrl);
  setRoleBadge(currentRole);
  persistPeerStatusSnapshot();
  persistPeerActivitySnapshot();

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }

  destroyYjs(false, false);

  let hasRoomSnapshot = false;
  let snapshotContent = "";
  let serverHadMeaningful = false;
  let serverHadDoc = false;
  let yjsStateBase64 = null;
  
  const serverReady = await pingServerStatus(localUrl, 5);
  if (!serverReady) {
    console.warn("[p2pmd] Server not responding, continuing anyway...");
  }

  try {
    const statusRes = await fetchWithTimeout(`${localUrl}/status`, {}, 2000);
    if (statusRes.ok) {
      const statusData = await statusRes.json();
      if (Array.isArray(statusData?.peerList)) {
        setPeerList(statusData.peerList);
      }
      if (Number.isFinite(Number(statusData?.peers))) {
        updatePeers(Number(statusData.peers));
      }
    }
  } catch {}

  try {
    const activityRes = await fetchWithTimeout(`${localUrl}/activity`, {}, 2000);
    if (activityRes.ok) {
      const activityData = await activityRes.json();
      if (Array.isArray(activityData?.activity)) {
        for (const event of activityData.activity.slice().reverse()) {
          addPeerActivity(event);
        }
      }
    }
  } catch {}
  
  let retries = 5;
  while (retries > 0) {
    try {
      const response = await fetchWithTimeout(`${localUrl}/doc`, {}, 3000);
      if (response.ok) {
        const data = await response.json();
        if (typeof data.content === "string") {
          serverHadDoc = true;
          snapshotContent = data.content;
          hasRoomSnapshot = hasMeaningfulContent(snapshotContent);
          serverHadMeaningful = hasRoomSnapshot;
        }
        break;
      }
    } catch (err) {
      retries--;
      if (retries > 0) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      } else {
        updatePeers(0);
      }
    }
  }

  let hostStateLoaded = false;
  try {
    const yjsRes = await fetchWithTimeout(`${localUrl}/doc/yjsstate`, {}, 3000);
    if (yjsRes.ok) {
      const yjsData = await yjsRes.json();
      if (typeof yjsData.yjsState === "string") yjsStateBase64 = yjsData.yjsState;
      // An answer with no state is a host with nothing written yet.
      hostStateLoaded = true;
    } else if (yjsRes.status === 404 && serverHadDoc) {
      // A host that answers with the note but keeps no Yjs state: its note
      // is all there is to take.
      hostStateLoaded = true;
    }
  } catch (e) {
    console.warn("[p2pmd] Failed to fetch /doc/yjsstate:", e);
  }

  if (!hasRoomSnapshot && !yjsStateBase64 && currentRoomKey) {
    const roomKey = currentRoomKey;
    let draftSnapshot = null;
    // Prefer shared room storage first (cross-device), then personal draft.
    const roomSnapshot = await loadRoomSnapshotFromHyperdrive(roomKey);
    let fallbackContent = roomSnapshot.content;
    let fallbackSource = "room";
    if (!roomSnapshot.found) {
      fallbackContent = await loadDraftFromHyperdrive(roomKey);
      fallbackSource = "draft";
      draftSnapshot = draftSnapshotCache.get(roomKey) || null;
    }
    if (!roomSnapshot.found && !hasMeaningfulContent(fallbackContent)) {
      fallbackContent = loadRoomDraft(roomKey);
      fallbackSource = "local-draft";
    }
    if (roomSnapshot.found || hasMeaningfulContent(fallbackContent)) {
      snapshotContent = fallbackContent;
      hasRoomSnapshot = true;
      if (!yjsStateBase64 && fallbackSource === "draft" && draftSnapshot?.yjsState) {
        yjsStateBase64 = draftSnapshot.yjsState;
      }
    }
  }

  if (snapshotContent !== markdownInput.value) {
    markdownInput.value = snapshotContent;
    renderPreview();
    if (hasRoomSnapshot && (!serverHadMeaningful || role === "host")) {
      await postContentNow();
    }
  }

  if (window.Y) {
    ydoc = new window.Y.Doc();
    ytext = ydoc.getText("content");
    ysettings = ydoc.getMap(ROOM_SETTINGS_MAP_NAME);
    ysettingsObserver = (_event, transaction) => {
      if (transaction.local) return;
      const sharedLatexMode = ysettings.get(ROOM_SETTINGS_LATEX_MODE_KEY);
      syncLatexModeFromRoomOnce(sharedLatexMode);
      if (hasSyncedLatexModeFromRoom && ysettings && ysettingsObserver) {
        ysettings.unobserve(ysettingsObserver);
        ysettingsObserver = null;
      }
    };
    ysettings.observe(ysettingsObserver);

    if (yjsStateBase64) {
      try {
        window.Y.applyUpdate(ydoc, base64ToBytes(yjsStateBase64), Y_ORIGIN_REMOTE);
      } catch (e) {
        console.warn("[p2pmd] Failed to apply Yjs state:", e);
      }
      const ytextContent = ytext.toString();
      if (ytextContent && ytextContent !== markdownInput.value) {
        markdownInput.value = ytextContent;
        renderPreview();
      }
    } else if (snapshotContent) {
      ydoc.transact(() => ytext.insert(0, snapshotContent));
    }

    prevText = ytext.toString();

    // Set up update listener before local modifications
    ydoc.on("update", (update, origin) => {
      if (origin === Y_ORIGIN_REMOTE) return;
      if (isApplyingRemote) return;
      if (pendingUpdate) {
        pendingUpdate = window.Y.mergeUpdates([pendingUpdate, update]);
      } else {
        pendingUpdate = update;
      }
      if (sendUpdateTimer) clearTimeout(sendUpdateTimer);
      sendUpdateTimer = setTimeout(flushYjsUpdate, 100);
    });

    // Apply saved state, then server state - Yjs auto-merges
    if (savedYjsState) {
      try {
        window.Y.applyUpdate(ydoc, base64ToBytes(savedYjsState), Y_ORIGIN_REMOTE);
      } catch (e) {
        console.warn("[p2pmd] Failed to apply saved Yjs state:", e);
      }
    }

    // If server has state, apply it - Yjs auto-merges with our saved state
    if (yjsStateBase64) {
      try {
        window.Y.applyUpdate(ydoc, base64ToBytes(yjsStateBase64), Y_ORIGIN_REMOTE);
        const mergedContent = ytext.toString();
        if (mergedContent !== markdownInput.value) {
          markdownInput.value = mergedContent;
          renderPreview();
        }
        prevText = mergedContent;
        // Lines saved from an earlier visit, past the end of the note as it is.
        if (trimOwnLineAttributions(mergedContent)) scheduleRoomLineAttributionsPersist();
      } catch (e) {
        console.warn("[p2pmd] Failed to apply server Yjs state:", e);
      }
    }

    const sharedLatexMode = ysettings.get(ROOM_SETTINGS_LATEX_MODE_KEY);
    if (currentRole === "host") {
      publishLatexModeToRoomSettings(getLocalLatexMode());
    } else if (typeof sharedLatexMode === "boolean") {
      syncLatexModeFromRoomOnce(sharedLatexMode);
      if (hasSyncedLatexModeFromRoom && ysettings && ysettingsObserver) {
        ysettings.unobserve(ysettingsObserver);
        ysettingsObserver = null;
      }
    }

    savedYjsState = null;

    ytext.observe((event) => {
      const newContent = ytext.toString();
      const oldContent = prevText;
      const delta = Array.from(event.changes.delta);
      const beforeRoomMap = _roomLineAttributions;
      const beforeLocalMap = _localLineAttributions;
      const origin = event?.transaction?.origin;

      if (origin !== Y_ORIGIN_LOCAL) {
        const shiftedRoom = shiftLineAttributionsByDelta(beforeRoomMap, oldContent, delta);
        const shiftedLocal = shiftLineAttributionsByDelta(beforeLocalMap, oldContent, delta);
        if (shiftedRoom.changed) {
          _roomLineAttributions = shiftedRoom.map;
        }
        if (shiftedLocal.changed) {
          _localLineAttributions = shiftedLocal.map;
        }
        // A line someone else wrote on is no longer this person's. Kept, it
        // went out with every presence and took the line back from whoever
        // wrote it.
        let droppedOwnLine = false;
        for (const line of lineChangesFromDelta(oldContent, delta).written) {
          const lineKey = String(line);
          if (_localLineAttributions[lineKey]) {
            delete _localLineAttributions[lineKey];
            droppedOwnLine = true;
          }
          if (_roomLineAttributions[lineKey]?.clientId === localClientId) {
            delete _roomLineAttributions[lineKey];
          }
        }
        if (trimOwnLineAttributions(newContent)) droppedOwnLine = true;
        if (shiftedRoom.changed || shiftedLocal.changed || droppedOwnLine) {
          scheduleRoomLineAttributionsPersist();
          updateLineAuthors(_roomLineAttributions);
          // Remote edits can shift this peer's authored line numbers; publish the
          // shifted local attribution map immediately so other peers don't lag.
          if (shiftedLocal.changed || droppedOwnLine) {
            schedulePresenceSend(true);
          }
        }
      }

      // Keep baseline aligned to authoritative CRDT text
      prevText = newContent;
      if (newContent === markdownInput.value) return;

      // Rebase local selection against Yjs delta so remote edits don't jump cursor.
      let s = markdownInput.selectionStart ?? 0;
      let e = markdownInput.selectionEnd ?? 0;
      let pos = 0;
      for (const d of delta) {
        if (d.retain) {
          pos += d.retain;
        } else if (d.insert) {
          const len = typeof d.insert === "string" ? d.insert.length : 0;
          if (pos < s) s += len;
          if (pos < e) e += len;
          pos += len;
        } else if (d.delete) {
          const len = d.delete;
          if (pos < s) s -= Math.min(len, s - pos);
          if (pos < e) e -= Math.min(len, e - pos);
        }
      }

      markdownInput.value = newContent;
      markdownInput.setSelectionRange(
        Math.max(0, Math.min(s, newContent.length)),
        Math.max(0, Math.min(e, newContent.length))
      );
      // Remote text applies do not fire input events; force gutter refresh so
      // previously-merged attribution lines are re-laid out against new content.
      updateLineAuthors(_roomLineAttributions);
      scheduleRender();
      scheduleDraftSave();
    });
  } else {
    ysettings = null;
    console.error("[p2pmd] Yjs failed to load; collaborative sync is unavailable.");
  }

  // A guest without the host's copy shows what it has, read only, and takes
  // the host's copy when the host is there.
  seededFromHost = currentRole === "host" || hostStateLoaded;
  updateEditable();
  if (!seededFromHost) setHostAway(true);

  connectSseChannel(localUrl, role);
  initCursorOverlay(markdownInput, localClientId);
  updateLineAuthors(_roomLineAttributions);

}






// openedFile: the id of a file the OS asked PeerSky to open. The browser
// starts the note with its text, so it never passes through this page.
async function createRoom({ openedFile = null } = {}) {
  const host = normalizeHost(localHostInput.value);
  const port = normalizePort(localPortInput.value, null);
  const payload = {
    secure: privateMode.checked,
    udp: udpMode.checked,
    host,
    port,
    ...(openedFile && { openedFile })
  };
  resetNetworkSettingsOnCreate();
  clearSetupError();
  showSpinner(true);
  try {
    const response = await fetch("hs://p2pmd?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok || !data.localUrl) {
      throw new Error(data.error || "Failed to create room");
    }
    currentRoomKey = data.key || null;
    currentRoomUrl = data.localUrl;
    justCreatedRoom = true;
    updateRoomStatus({ key: data.key, localUrl: data.localUrl });
    const state = {
      key: data.key,
      localUrl: data.localUrl,
      secure: data.secure,
      udp: data.udp,
      host: data.localHost,
      port: data.localPort,
      hosted: true,
      creator: true
    };
    persistRoomState(state);
    updateRoomUrl(state);
    // Don't call joinRoom - server is already running from create action
    // Just connect to SSE and post initial content
    await connectToRoom(data.localUrl, "host");
    await postContentNow();
    scheduleDraftSave();
    // Clear flag after a short delay to allow auto-join on real page reloads
    setTimeout(() => { justCreatedRoom = false; }, 2000);
  } catch (error) {
    showSetupError(error.message || "Failed to create room");
  } finally {
    showSpinner(false);
  }
}

async function joinRoomWithOptions(key, options) {
  const payload = {
    key,
    secure: options.secure,
    udp: options.udp
  };
  // Looking for a shared note elsewhere: PeerSky must not host it as part of the look.
  if (options.joinOnly) payload.joinOnly = true;
  if (options.host) payload.host = options.host;
  if (options.port !== null && options.port !== undefined) payload.port = options.port;
  const response = await fetch("hs://p2pmd?action=join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok || !data.localUrl) {
    throw new Error(data.error || "Failed to join room");
  }
  return data;
}

async function rehostRoom(key, state) {
  let initialContent = "";
  let initialYjsState = null;
  let initialSource = "none";
  try {
    const roomSnapshot = await loadRoomSnapshotFromHyperdrive(key);
    // Prefer draft snapshot with Yjs state to preserve CRDT history across rehost.
    const draftContent = await loadDraftFromHyperdrive(key);
    const draftSnapshot = draftSnapshotCache.get(key) || null;
    if (draftSnapshot?.yjsState) {
      initialContent = draftSnapshot.content ?? draftContent ?? "";
      initialYjsState = draftSnapshot.yjsState;
      initialSource = "draft-yjs";
    } else if (roomSnapshot.found) {
      // Shared room file exists (even if empty) and should be treated as authoritative.
      initialContent = roomSnapshot.content;
      initialSource = "room";
    } else {
      // Fallback to personal draft only if shared room snapshot does not exist.
      if (hasMeaningfulContent(draftContent)) {
        initialContent = draftContent;
        initialSource = "draft";
      }
      if (!hasMeaningfulContent(initialContent)) {
        initialContent = loadRoomDraft(key);
        initialSource = "local-draft";
      }
    }
  } catch {}

  const payload = {
    key,
    secure: state.secure,
    udp: state.udp,
    initialContent
  };
  if (initialYjsState) {
    payload.initialYjsState = initialYjsState;
  }
  
  // Only include host if it's not empty
  const normalizedHost = state.host ? normalizeHost(state.host) : "";
  if (normalizedHost && normalizedHost !== "") {
    payload.host = normalizedHost;
  }
  
  if (state.port !== null && state.port !== undefined) {
    payload.port = state.port;
  }
  const response = await fetch("hs://p2pmd?action=rehost", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok || !data.localUrl) {
    throw new Error(data.error || "Failed to rehost room");
  }
  return data;
}

function buildJoinOptions(state) {
  const urlParts = parseLocalUrl(state.localUrl);
  
  // Get normalized hosts, filtering out empty strings
  const stateHost = state.host ? normalizeHost(state.host) : null;
  const urlHost = urlParts.host ? normalizeHost(urlParts.host) : null;
  const inputHost = normalizeHost(localHostInput.value);
  
  // Use the first non-empty host, or undefined if all are empty
  const host = (stateHost && stateHost !== "") ? stateHost :
               (urlHost && urlHost !== "") ? urlHost :
               (inputHost && inputHost !== "") ? inputHost :
               undefined;
  
  const extractedPort = extractPort(localHostInput.value);
  
  let port = null;
  if (state.port !== null && state.port !== undefined && state.port > 0) {
    port = state.port;
  } else if (urlParts.port) {
    port = urlParts.port;
  } else if (localPortInput.value) {
    port = normalizePort(localPortInput.value, extractedPort || null);
  }
  
  // Build join options from state
  const options = {
    secure: typeof state.secure === "boolean" ? state.secure : undefined,
    udp: typeof state.udp === "boolean" ? state.udp : undefined
  };
  
  if (host) {
    options.host = host;
  }
  
  if (port !== null && port !== undefined) {
    options.port = port;
  }
  
  return options;
}

// How long a shared note is looked for on the person's other devices before
// this one hosts its own copy.
const SHARED_NOTE_LOOK_MS = 8000;

// Whether anybody is hosting the room behind a join. A join comes back as
// soon as the local end is listening, whether or not anyone is there.
async function roomAnswers(localUrl, budgetMs) {
  const deadline = Date.now() + budgetMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetchWithTimeout(`${localUrl}/status`, {}, Math.min(3000, Math.max(500, deadline - Date.now())));
      if (res.ok) return true;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

async function closeRoomSession(key) {
  try {
    await fetch("hs://p2pmd?action=close", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key })
    });
  } catch {}
}

async function enterJoinedRoom(key, data, options, resolvedState, role) {
  currentRoomKey = data.key || key;
  updateRoomStatus({ key, localUrl: data.localUrl });
  const nextState = {
    key,
    localUrl: data.localUrl,
    secure: typeof data.secure === "boolean" ? data.secure : options.secure,
    udp: typeof data.udp === "boolean" ? data.udp : options.udp,
    host: data.localHost || options.host,
    port: data.localPort || options.port,
    hosted: role === "host",
    creator: Boolean(resolvedState.creator || resolvedState.hosted || resolvedState.isHosted),
    ...(resolvedState.shared && { shared: true })
  };
  localHostInput.value = nextState.host || "";
  localPortInput.value = nextState.port || "";
  if (typeof nextState.secure === "boolean") setPrivacyChoice(nextState.secure);
  if (typeof nextState.udp === "boolean") udpMode.checked = nextState.udp;
  persistRoomState(nextState);
  updateRoomUrl(nextState);
  await connectToRoom(data.localUrl, role);
  scheduleDraftSave();
}

async function joinRoom(key, state = {}) {
  clearSetupError();
  showSpinner(true);
  const storedState = resolveRoomState(key) || {};
  // Merge stored state with passed state so hosted/creator flags from storage
  // are preserved even when the URL state doesn't include them (e.g. on restart)
  const resolvedState = { ...storedState, ...(state || {}) };
  const baseOptions = buildJoinOptions(resolvedState);
  const attempts = [baseOptions];
  let lastError = null;
  try {
    const shouldRehost = Boolean(resolvedState.hosted || resolvedState.isHosted || resolvedState.creator);
    // A note on more than one of this person's devices is joined before it is
    // hosted, so two of them never host it at once and drift apart. Only when
    // nobody answers does this device host its own copy, and with no copy
    // here it says so rather than putting up an empty note.
    if (resolvedState.shared) {
      // A join that could not even look, such as one whose port is busy here,
      // fails as it is: somebody may still have the note open.
      const data = await joinRoomWithOptions(key, { ...baseOptions, joinOnly: true });
      if (await roomAnswers(data.localUrl, SHARED_NOTE_LOOK_MS)) {
        await enterJoinedRoom(key, data, baseOptions, resolvedState, data.hosted ? "host" : "client");
        return;
      }
      await closeRoomSession(key);
      if (!shouldRehost) {
        throw new Error("Nobody has this note open right now, and there is no copy of it on this device.");
      }
    }
    if (shouldRehost) {
      try {
        const data = await rehostRoom(key, resolvedState);
        currentRoomKey = data.key || key;
        updateRoomStatus({ key, localUrl: data.localUrl });
        const nextState = {
          key,
          localUrl: data.localUrl,
          secure: typeof data.secure === "boolean" ? data.secure : resolvedState.secure,
          udp: typeof data.udp === "boolean" ? data.udp : resolvedState.udp,
          host: data.localHost || resolvedState.host,
          port: data.localPort || resolvedState.port,
          hosted: true,
          creator: true,
          ...(resolvedState.shared && { shared: true })
        };
        localHostInput.value = nextState.host || "";
        localPortInput.value = nextState.port || "";
        if (typeof nextState.secure === "boolean") setPrivacyChoice(nextState.secure);
        if (typeof nextState.udp === "boolean") udpMode.checked = nextState.udp;
        persistRoomState(nextState);
        updateRoomUrl(nextState);
        await connectToRoom(data.localUrl, "host");
        scheduleDraftSave();
        return;
      } catch (error) {
        console.error("[p2pmd] rehost failed", error);
        lastError = error;
      }
      // Joining it was tried first, and nobody answered.
      if (resolvedState.shared) throw lastError || new Error("Failed to open this note");
    }
    for (const options of attempts) {
      try {
        const data = await joinRoomWithOptions(key, options);
        // A join listens here whether or not anybody hosts the note, so the
        // host is asked first. Nobody answering used to leave the page waiting
        // and then open an empty note, which lost what was typed into it.
        if (!data.hosted) {
          setLoadingMessage("Looking for the host…");
          if (!(await roomAnswers(data.localUrl, HOST_LOOK_MS))) {
            await closeRoomSession(key);
            throw new Error(NO_HOST_MESSAGE);
          }
        }
        // With a copy here and nobody else answering, the desktop hosts it.
        await enterJoinedRoom(key, data, options, resolvedState, data.hosted ? "host" : "client");
        return;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("Failed to join room");
  } catch (error) {
    // Back on the start screen with the key still in the box, to try again.
    if (!currentRoomUrl) {
      joinRoomKey.value = key;
      syncJoinButton();
      setView("setup");
      void loadRecentRooms();
    }
    showSetupError(error.message || "Failed to join room");
  } finally {
    setLoadingMessage("");
    showSpinner(false);
  }
}

async function disconnectRoom() {
  const disconnectKey = currentRoomKey;
  const disconnectContent = noteText();

  if (disconnectKey) {
    saveRoomDraft(disconnectKey, disconnectContent);
    persistRoomLineAttributionsNow();
  }

  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (sendTimer) { clearTimeout(sendTimer); sendTimer = null; }
  if (sendUpdateTimer) { clearTimeout(sendUpdateTimer); sendUpdateTimer = null; }
  if (flushRetryTimer) { clearTimeout(flushRetryTimer); flushRetryTimer = null; }
  if (presenceSendTimer) { clearTimeout(presenceSendTimer); presenceSendTimer = null; }
  if (typingResetTimer) { clearTimeout(typingResetTimer); typingResetTimer = null; }
  isLocalTyping = false;
  lastPresencePayload = "";

  if (pendingUpdate && currentRoomUrl) {
    try { await flushYjsUpdate(); } catch {}
  }
  if (currentRoomUrl) {
    try { await postContentNow(); } catch {}
  }
  if (disconnectKey) {
    await Promise.allSettled([
      saveRoomToHyperdrive(disconnectKey, disconnectContent),
      saveDraft({ force: true })
    ]);
  }

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  currentRole = null;

  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }

  destroyYjs(false, false);

  // Clear saved state since user explicitly disconnected
  savedYjsState = null;

  const key = currentRoomKey;
  if (key) {
    try {
      await fetch("hs://p2pmd?action=close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key })
      });
    } catch {}
  }
  currentRoomUrl = null;
  currentRoomKey = null;
  currentPeerList = [];
  peerActivityLog = [];
  updatePeers(0);
  updatePeersLink();
  safeLocalStorageRemove(ACTIVE_ROOM_STATUS_KEY);
  if (roomRoleBadge) {
    roomRoleBadge.classList.add("hidden");
    roomRoleBadge.classList.remove("host", "client", "viewer");
  }
  roomStatus.classList.add("hidden");
  updateRoomUrl(null);
  // The next note starts private, whatever this one was.
  setPrivacyChoice(true);
  hostReachable = false;
  seededFromHost = false;
  setHostAway(false);
  updateEditable();
  announceNote();
  setView("setup");
  await loadRecentRooms();
}

function toggleTitleInput() {
  if (protocolSelect.value === "hyper") {
    titleInput.classList.remove("hidden");
    titleInput.setAttribute("required", "");
    visibilityControl.classList.remove("hidden");
  } else {
    titleInput.classList.add("hidden");
    titleInput.removeAttribute("required");
    // ipfs:// and the web have no private drive: anyone with the link reads it.
    visibilityControl.classList.add("hidden");
  }
}

function updateVisibilityHelp() {
  visibilitySelect.title = PUBLISH_VISIBILITY_HELP[normalizePublishVisibility(visibilitySelect.value)];
}

function updateSelectorURL() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view");
  if (view === "setup") {
    params.delete("protocol");
  } else {
    params.set("protocol", protocolSelect.value);
  }
  const base = window.location.pathname + window.location.hash;
  const query = params.toString();
  const nextUrl = query ? `${base}?${query}` : base;
  history.replaceState(null, "", nextUrl);
}

async function getOrCreateHyperdrive(timeoutMs = DRIVE_LOOKUP_TIMEOUT_MS) {
  if (!hyperdriveUrl) {
    try {
      // Without a timeout a silent protocol handler leaves the caller waiting
      // forever, which is how a stuck upload placeholder happens.
      hyperdriveUrl = await resolveDriveUrl("p2pmd", timeoutMs);
    } catch (error) {
      console.error("[getOrCreateHyperdrive] Error generating Hyperdrive key:", error);
      throw error;
    }
  }
  return hyperdriveUrl;
}

// The drive a private note goes to, asked for the way the Hyperdrive app asks
// for its private drives. PeerSky makes it the first time and remembers it.
async function getPrivatePublishDrive(timeoutMs = DRIVE_LOOKUP_TIMEOUT_MS) {
  if (!privateHyperdriveUrl) {
    const response = await fetchWithTimeout(publishDriveRequestUrl("private"), { method: "POST" }, timeoutMs);
    const text = (await response.text()).trim();
    if (!response.ok) {
      throw new Error(`Failed to open the private drive: ${text || response.statusText}`);
    }
    if (!text.startsWith("hyper://")) {
      throw new Error(`Invalid hyperdrive URL received: ${text}`);
    }
    privateHyperdriveUrl = withSlash(text);
  }
  return privateHyperdriveUrl;
}

async function buildPublishHtml(markdown, { forPdf = false } = {}) {
  const useIEEE = window.latexModeEnabled && window.ieeeModeEnabled;
  let rendered = renderDocument(markdown || "", { ieeeLayout: useIEEE });
  if (forPdf && !useIEEE) rendered = fitNoteTables(rendered);
  const katexCSS = await loadKatexCSS();
  const footer = `<footer class="p2pmd-footer">Made by <a href="https://github.com/p2plabsxyz/p2pmd" target="_blank" rel="noopener noreferrer">p2pmd</a> and published with <a href="https://peersky.p2plabs.xyz/" target="_blank" rel="noopener noreferrer">PeerSky</a>.</footer>`;
  const bodyContent = useIEEE ? `<article class="ieee-paper-shell">${rendered}</article>` : rendered;
  const pageFooter = useIEEE ? "" : footer;
  return `<!DOCTYPE html>
<html lang="en" style="background:#ffffff;color:#111111">
<head>
  <meta charset="utf-8">
  <title>p2pmd document</title>
  <style>${katexCSS}</style>
  <style>${publishCSS}</style>
  ${useIEEE ? `<style>${ieeePaperCSS}</style>` : `<style>${NOTE_PAGE_CSS}</style>`}
</head>
<body style="background:#ffffff;color:#111111" class="p2pmd-note${useIEEE ? ' ieee-paper' : ''}">
  ${bodyContent}
  ${pageFooter}
</body>
</html>`;
}

async function buildSlidesHtml(markdown) {
  // Match slide delimiters: --- surrounded by blank lines OR <!-- slide --> comment
  const slideDelimiters = /\n\n---\n\n|^---\n\n|\n\n---$|^<!-- slide -->$/gm;
  const slides = markdown.split(slideDelimiters)
    .map(slide => slide.trim())
    .filter(slide => slide.length > 0);
  
  const slidesHtml = slides.map((slideContent, index) => {
    const rendered = renderMarkdown(slideContent);
    return `<div class="slide${index === 0 ? ' active' : ''}">${rendered}</div>`;
  }).join('\n');

  const katexCSS = await loadKatexCSS();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Presentation Slides</title>
  <style>${katexCSS}</style>
  <style>
    @font-face {
      font-family: 'FontWithASyntaxHighlighter';
      src: url('browser://theme/fonts/FontWithASyntaxHighlighter-Regular.woff2') format('woff2');
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #ffffff; color: #1a1a1a; overflow: hidden; height: 100vh; width: 100vw; display: flex; flex-direction: column; }
    #slides-container { position: relative; flex: 1; width: 100%; display: flex; align-items: center; justify-content: center; }
    #slides-footer { padding: 0.75rem; text-align: center; font-size: 0.85rem; color: rgba(0, 0, 0, 0.4); background: transparent; }
    #slides-footer a { color: rgba(0, 0, 0, 0.5); text-decoration: none; }
    #slides-footer a:hover { color: rgba(0, 0, 0, 0.7); text-decoration: underline; }
    .slide { display: none; width: 90%; max-width: 1200px; height: 85%; padding: 4rem; background: #fff; color: #1a1a1a; overflow-y: auto; animation: slideIn 0.3s ease-out; text-align: center; flex-direction: column; align-items: center; justify-content: center; }
    .slide.active { display: flex; }
    .slide > * { max-width: 100%; }
    @keyframes slideIn { from { opacity: 0; transform: translateX(20px); } to { opacity: 1; transform: translateX(0); } }
    .slide h1 { font-size: 4rem; margin-bottom: 2rem; color: #1a1a1a; text-align: center; }
    .slide h2 { font-size: 3rem; margin: 2rem 0 1.5rem; color: #333; text-align: center; }
    .slide h3 { font-size: 2.2rem; margin: 1.5rem 0 1rem; color: #444; text-align: center; }
    .slide h4 { font-size: 1.8rem; margin: 1.2rem 0 0.8rem; color: #555; text-align: center; }
    .slide h5 { font-size: 1.5rem; margin: 1rem 0 0.6rem; color: #666; text-align: center; }
    .slide h6 { font-size: 1.3rem; margin: 0.8rem 0 0.5rem; color: #777; text-align: center; }
    .slide p { font-size: 1.5rem; line-height: 2; margin-bottom: 1.2rem; color: #333; text-align: center; }
    .slide ul, .slide ol { font-size: 1.5rem; line-height: 2; margin: 0 auto 1.2rem; margin-bottom: 1.2rem; display: inline-block; text-align: left; }
    .slide li { margin-bottom: 0.8rem; }
    .slide pre { background: #2d2d2d; color: #f8f8f2; padding: 1.5rem; border-radius: 6px; overflow-x: auto; margin: 1.5rem auto; font-size: 1.2rem; max-width: 90%; text-align: left; }
    .slide code { font-family: 'FontWithASyntaxHighlighter', monospace; background: #2d2d2d; color: #f8f8f2; padding: 0.2rem 0.5rem; border-radius: 4px; font-size: 1.1rem; }
    .slide pre code { background: transparent; padding: 0; }
    .slide blockquote { border-left: 4px solid #0066cc; padding-left: 1.5rem; margin: 1.5rem auto; font-style: italic; color: #555; max-width: 80%; text-align: left; display: inline-block; }
    .slide img { max-width: 90%; max-height: 60vh; width: auto; height: auto; border-radius: 6px; margin: 1.5rem auto; display: block; object-fit: contain; }
    .slide a { color: #0066cc; text-decoration: none; }
    .slide a:hover { text-decoration: underline; }
    .nav-arrow { position: fixed; top: 50%; transform: translateY(-50%); background: rgba(0,0,0,0.1); border: none; color: #333; font-size: 3rem; width: 80px; height: 80px; border-radius: 50%; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: opacity 0.5s ease, transform 0.3s ease, background 0.3s ease; z-index: 100; opacity: 1; }
    .nav-arrow.hidden { opacity: 0; pointer-events: none; }
    .nav-arrow:hover { background: rgba(0,0,0,0.2); transform: translateY(-50%) scale(1.1); }
    .nav-arrow:active { transform: translateY(-50%) scale(0.95); }
    .nav-arrow.disabled { opacity: 0.3; cursor: not-allowed; }
    .nav-arrow.disabled:hover { background: rgba(0,0,0,0.1); transform: translateY(-50%) scale(1); }
    #prev-arrow { left: 2rem; }
    #next-arrow { right: 2rem; }
    #progress-bar { position: fixed; bottom: 0; left: 0; height: 4px; background: #0066cc; transition: width 0.3s ease; z-index: 101; }
    #slide-counter { position: fixed; bottom: 1rem; right: 2rem; background: rgba(0,0,0,0.1); color: #333; padding: 0.5rem 1rem; border-radius: 20px; font-size: 0.9rem; z-index: 100; transition: opacity 0.5s ease; }
    #slide-counter.hidden { opacity: 0; }
    @media (max-width: 768px) { .slide { width: 95%; height: 90%; padding: 2rem; } .slide h1 { font-size: 2rem; } .slide h2 { font-size: 1.6rem; } .slide p, .slide ul, .slide ol { font-size: 1.1rem; } .nav-arrow { width: 60px; height: 60px; font-size: 2rem; } #prev-arrow { left: 1rem; } #next-arrow { right: 1rem; } }
  </style>
</head>
<body>
  <div id="slides-container">${slidesHtml}</div>
  <div id="slides-footer">
    Made by <a href="https://github.com/p2plabsxyz/p2pmd" target="_blank" rel="noopener noreferrer">p2pmd</a> in <a href="https://peersky.p2plabs.xyz/" target="_blank" rel="noopener noreferrer">PeerSky</a>
  </div>
  <button id="prev-arrow" class="nav-arrow" aria-label="Previous slide">‹</button>
  <button id="next-arrow" class="nav-arrow" aria-label="Next slide">›</button>
  <div id="progress-bar"></div>
  <div id="slide-counter"></div>
  <script>
    let currentSlide = 0;
    const slides = document.querySelectorAll('.slide');
    const totalSlides = slides.length;
    function updateUI() {
      const progress = ((currentSlide + 1) / totalSlides) * 100;
      document.getElementById('progress-bar').style.width = progress + '%';
      document.getElementById('slide-counter').textContent = (currentSlide + 1) + ' / ' + totalSlides;
      const prevBtn = document.getElementById('prev-arrow');
      const nextBtn = document.getElementById('next-arrow');
      prevBtn.classList.toggle('disabled', currentSlide === 0);
      nextBtn.classList.toggle('disabled', currentSlide === totalSlides - 1);
    }
    function showSlide(index) {
      if (index < 0 || index >= totalSlides) return;
      slides[currentSlide].classList.remove('active');
      currentSlide = index;
      slides[currentSlide].classList.add('active');
      updateUI();
    }
    function nextSlide() { if (currentSlide < totalSlides - 1) showSlide(currentSlide + 1); }
    function prevSlide() { if (currentSlide > 0) showSlide(currentSlide - 1); }
    document.getElementById('prev-arrow').addEventListener('click', prevSlide);
    document.getElementById('next-arrow').addEventListener('click', nextSlide);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') prevSlide();
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ') { e.preventDefault(); nextSlide(); }
      else if (e.key === 'Home') showSlide(0);
      else if (e.key === 'End') showSlide(totalSlides - 1);
    });
    document.getElementById('slides-container').addEventListener('click', (e) => {
      const clickX = e.clientX;
      const windowWidth = window.innerWidth;
      if (clickX < windowWidth / 2) prevSlide(); else nextSlide();
    });
    let hideTimeout;
    function showControls() {
      document.getElementById('prev-arrow').classList.remove('hidden');
      document.getElementById('next-arrow').classList.remove('hidden');
      document.getElementById('slide-counter').classList.remove('hidden');
      clearTimeout(hideTimeout);
      hideTimeout = setTimeout(() => {
        document.getElementById('prev-arrow').classList.add('hidden');
        document.getElementById('next-arrow').classList.add('hidden');
        document.getElementById('slide-counter').classList.add('hidden');
      }, 2000);
    }
    document.addEventListener('mousemove', showControls);
    document.addEventListener('keydown', showControls);
    showControls();
    updateUI();
  </script>
</body>
</html>`;
}

function normalizeFileBase(value) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) return "p2pmd-document";
  const normalized = trimmed
    .replace(/^hs:\/\//i, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return normalized || "p2pmd-document";
}

function getExportFileName(extension) {
  const title = titleInput?.value?.trim() || "";
  // The note's own title when the document has none, never its key, which
  // lets whoever reads the file name into the note.
  const base = title || p2pmdNoteTitle(markdownInput?.value || "").replace(/\.\.\.$/, "") || "p2pmd-document";
  return `${normalizeFileBase(base)}.${extension}`;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function exportAsHtml() {
  const markdown = markdownInput.value;
  const html = isSlideMode ? await buildSlidesHtml(markdown) : await buildPublishHtml(markdown);
  const fileName = getExportFileName("html");
  const blob = new Blob([html], { type: "text/html" });
  triggerDownload(blob, fileName);
  if (exportMenu?.open) exportMenu.open = false;
}

async function exportAsSlides() {
  const markdown = markdownInput.value;
  const slidesHtml = await buildSlidesHtml(markdown);
  const fileName = getExportFileName("slides.html");
  const blob = new Blob([slidesHtml], { type: "text/html" });
  triggerDownload(blob, fileName);
  if (exportMenu?.open) exportMenu.open = false;
}

let currentSlideIndex = 0;
let slidesData = [];
let isSlideMode = false;

function clampSlideIndex(index, totalSlides) {
  if (!Number.isFinite(index) || totalSlides <= 0) return 0;
  return Math.max(0, Math.min(Math.floor(index), totalSlides - 1));
}

function autoRenderSlides() {
  const markdown = markdownInput.value;
  const previousSlideIndex = currentSlideIndex;
  const cursorSlideIndex = getCursorSlideIndex();
  // Match slide delimiters: --- surrounded by blank lines OR <!-- slide --> comment
  const slideDelimiters = /\n\n---\n\n|^---\n\n|\n\n---$|^<!-- slide -->$/gm;
  slidesData = markdown.split(slideDelimiters)
    .map(slide => slide.trim())
    .filter(slide => slide.length > 0);
  
  if (slidesData.length === 0) return;
  
  isSlideMode = true;
  window.isSlideMode = true;
  currentSlideIndex = clampSlideIndex(previousSlideIndex, slidesData.length);
  if (document.activeElement === markdownInput) {
    currentSlideIndex = clampSlideIndex(cursorSlideIndex, slidesData.length);
  }
  
  markdownPreview.classList.add('hidden');
  slidesPreview.classList.remove('hidden');
  viewSlidesButton.style.background = 'var(--browser-theme-secondary-highlight)';
  fullPreviewButton.classList.remove('hidden');
  
  renderInlineSlides();
}

function viewAsSlides() {
  const markdown = markdownInput.value;
  // Match slide delimiters: --- surrounded by blank lines OR <!-- slide --> comment
  const slideDelimiters = /\n\n---\n\n|^---\n\n|\n\n---$|^<!-- slide -->$/gm;
  const hasSlideDelimiters = slideDelimiters.test(markdown);
  
  if (!hasSlideDelimiters) {
    const skipConfirmation = markdown.trim().length === 0;
    insertSlidesTemplate(skipConfirmation);
    return;
  }
  
  // Re-create regex for split (test() consumed it)
  const splitDelimiters = /\n\n---\n\n|^---\n\n|\n\n---$|^<!-- slide -->$/gm;
  slidesData = markdown.split(splitDelimiters)
    .map(slide => slide.trim())
    .filter(slide => slide.length > 0);
  
  isSlideMode = true;
  window.isSlideMode = true;
  currentSlideIndex = 0;
  
  markdownPreview.classList.add('hidden');
  slidesPreview.classList.remove('hidden');
  viewSlidesButton.style.background = 'var(--browser-theme-secondary-highlight)';
  fullPreviewButton.classList.remove('hidden');
  
  renderInlineSlides();
}

function exitSlideMode() {
  isSlideMode = false;
  window.isSlideMode = false;
  markdownPreview.classList.remove('hidden');
  slidesPreview.classList.add('hidden');
  viewSlidesButton.style.background = '';
  fullPreviewButton.classList.add('hidden');
}

function renderInlineSlides() {
  if (!isSlideMode || slidesData.length === 0) return;
  
  const slidesHtml = slidesData.map((slideContent, index) => {
    const rendered = renderMarkdown(slideContent);
    return `<div class="slide${index === currentSlideIndex ? ' active' : ''}">${rendered}</div>`;
  }).join('\n');
  
  slidesPreview.innerHTML = `
    <div class="slides-content">
      ${slidesHtml}
      <button id="slides-prev" class="slides-nav" aria-label="Previous slide">‹</button>
      <button id="slides-next" class="slides-nav" aria-label="Next slide">›</button>
      <div id="slides-progress"></div>
      <div id="slides-counter"></div>
    </div>
    <div class="slides-footer">
      Made by <a href="https://github.com/p2plabsxyz/peersky-browser/tree/main/src/pages/p2p/p2pmd" target="_blank" rel="noopener noreferrer">p2pmd</a> with <a href="https://peersky.xyz" target="_blank" rel="noopener noreferrer">PeerSky</a>
    </div>
  `;
  
  updateInlineSlidesUI();
  attachInlineSlidesListeners();
}

function updateInlineSlidesUI() {
  const progress = ((currentSlideIndex + 1) / slidesData.length) * 100;
  const progressBar = document.getElementById('slides-progress');
  const counter = document.getElementById('slides-counter');
  const prevBtn = document.getElementById('slides-prev');
  const nextBtn = document.getElementById('slides-next');
  
  if (progressBar) progressBar.style.width = progress + '%';
  if (counter) counter.textContent = (currentSlideIndex + 1) + ' / ' + slidesData.length;
  
  if (prevBtn) {
    if (currentSlideIndex === 0) {
      prevBtn.classList.add('disabled');
    } else {
      prevBtn.classList.remove('disabled');
    }
  }
  
  if (nextBtn) {
    if (currentSlideIndex === slidesData.length - 1) {
      nextBtn.classList.add('disabled');
    } else {
      nextBtn.classList.remove('disabled');
    }
  }
}

function showInlineSlide(index) {
  if (index < 0 || index >= slidesData.length) return;
  
  const slides = slidesPreview.querySelectorAll('.slide');
  if (slides[currentSlideIndex]) slides[currentSlideIndex].classList.remove('active');
  currentSlideIndex = index;
  if (slides[currentSlideIndex]) slides[currentSlideIndex].classList.add('active');
  updateInlineSlidesUI();
}

function nextInlineSlide() {
  if (currentSlideIndex < slidesData.length - 1) {
    showInlineSlide(currentSlideIndex + 1);
  }
}

function prevInlineSlide() {
  if (currentSlideIndex > 0) {
    showInlineSlide(currentSlideIndex - 1);
  }
}

function attachInlineSlidesListeners() {
  const prevBtn = document.getElementById('slides-prev');
  const nextBtn = document.getElementById('slides-next');
  
  if (prevBtn) prevBtn.addEventListener('click', prevInlineSlide);
  if (nextBtn) nextBtn.addEventListener('click', nextInlineSlide);
}

function insertSlidesTemplate(skipConfirmation = false) {
  const template = `# Welcome to Your Presentation

Your first slide content goes here

<!-- Speaker notes: Introduce yourself and the topic -->

---

# Slide 2: Key Points

- Point 1
- Point 2
- Point 3

<!-- Speaker notes: Elaborate on each point -->

---

# Slide 3: More Content

Add your content here

<!-- Speaker notes: Add additional context -->

---

# Thank You!

Any questions?

<!-- Speaker notes: Open floor for Q&A -->`;
  
  if (!skipConfirmation && markdownInput.value.trim().length > 0) {
    const confirmed = confirm("This will clear your notes and give you a slides template. Continue?");
    if (!confirmed) return false;
  }
  
  markdownInput.value = template;
  const templateLineCount = (template.match(/\n/g) || []).length + 1;
  attributeLocalLineRange(1, templateLineCount, { reset: true });
  renderPreview();
  scheduleSend();
  scheduleDraftSave();
  
  setTimeout(() => {
    autoRenderSlides();
  }, 100);
  
  return true;
}

function getCursorSlideIndex() {
  const cursorPos = markdownInput.selectionStart;
  const textBeforeCursor = markdownInput.value.substring(0, cursorPos);
  const slideDelimiters = /^---$|^<!-- slide -->$/gm;
  const matches = textBeforeCursor.match(slideDelimiters);
  return matches ? matches.length : 0;
}

async function openFullPreview() {
  const markdown = markdownInput.value;
  const slidesHtml = await buildSlidesHtml(markdown);
  const blob = new Blob([slidesHtml], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  const slidesWindow = window.open(url, "_blank");
  // PeerSky opens the slides in a new tab and hands back no window, so only
  // a browser that blocked them gets the message.
  if (!slidesWindow && !window.peersky) {
    alert("Please allow pop-ups to view slides in full screen");
  }
}

// A research paper's PDF is the preview's pages (paper-pages.js), a page to
// a sheet of A4, so it has just what the preview shows. It printed the note
// its own way before, and the preview cut pages another, so a table that fit
// in the PDF ran over the next column in the preview. Any other note prints
// as published.
async function buildPdfHtml(markdown) {
  if (window.latexModeEnabled && window.ieeeModeEnabled) {
    const pages = await paperPagesHtml(markdown || "");
    if (pages) {
      const katexCSS = await loadKatexCSS();
      return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>p2pmd document</title>
  <style>${katexCSS}</style>
  <style>${PAPER_PAGES_CSS}</style>
  <style>${PAPER_PRINT_PAGE_CSS}</style>
</head>
<body class="ieee-paper-pages">
${pages}
</body>
</html>`;
    }
  }
  return buildPublishHtml(markdown, { forPdf: true });
}

async function exportToPdf() {
  const html = await buildPdfHtml(markdownInput.value);
  const fileName = getExportFileName("pdf");
  if (window.peersky?.printToPdf) {
    // An export that made no PDF did nothing the person could see. They are
    // told why now, a call that fails outright included.
    let result;
    try {
      result = await window.peersky.printToPdf(html, fileName);
    } catch {
      result = { error: "failed" };
    }
    if (exportMenu?.open) exportMenu.open = false;
    const problem = pdfExportProblem(result);
    if (problem) alert(problem);
    return;
  }
  const blob = new Blob([html], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  const printWindow = window.open(url, "_blank");
  if (!printWindow) {
    const frame = document.createElement("iframe");
    frame.style.position = "fixed";
    frame.style.left = "-10000px";
    frame.style.top = "0";
    frame.style.width = "1200px";
    frame.style.height = "1600px";
    frame.style.border = "0";
    frame.style.pointerEvents = "none";
    let cleanupCalled = false;
    const cleanup = () => {
      if (cleanupCalled) return;
      cleanupCalled = true;
      frame.remove();
      URL.revokeObjectURL(url);
      if (exportMenu?.open) exportMenu.open = false;
    };
    frame.onload = () => {
      setTimeout(() => {
        try {
          const win = frame.contentWindow;
          win?.addEventListener("afterprint", cleanup);
          win?.focus();
          win?.print();
        } catch {}
      }, 200);
    };
    document.body.appendChild(frame);
    const frameDoc = frame.contentWindow?.document;
    if (!frameDoc) {
      cleanup();
      return;
    }
    frameDoc.open();
    frameDoc.write(html);
    frameDoc.close();
    if (exportMenu?.open) exportMenu.open = false;
    setTimeout(cleanup, 4000);
    return;
  }
  const cleanup = () => {
    URL.revokeObjectURL(url);
    try {
      printWindow.close();
    } catch {}
    if (exportMenu?.open) exportMenu.open = false;
  };
  printWindow.addEventListener("load", () => {
    setTimeout(() => {
      try {
        printWindow.addEventListener("afterprint", cleanup);
        printWindow.focus();
        printWindow.print();
      } catch {
        cleanup();
      }
    }, 200);
  });
}

function addPublishUrl(url, { isPrivate = false } = {}) {
  const listItem = document.createElement("li");
  const link = document.createElement("a");
  link.href = url;
  link.textContent = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  if (isPrivate) {
    const badge = document.createElement("em");
    badge.className = "publish-badge";
    badge.textContent = "Private";
    badge.title = PUBLISH_VISIBILITY_HELP.private;
    listItem.append(badge);
  }

  const copyContainer = document.createElement("span");
  copyContainer.textContent = "⊕";
  copyContainer.onclick = async function () {
    let success = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        success = true;
      } else {
        throw new Error("Clipboard API unavailable");
      }
    } catch (err) {
      console.warn("Clipboard API failed, attempting fallback...", err);
      const textArea = document.createElement("textarea");
      textArea.value = url;
      textArea.style.position = "fixed";
      textArea.style.left = "-9999px";
      document.body.appendChild(textArea);
      textArea.select();
      try {
        success = document.execCommand("copy");
      } catch (e) {
        console.error("Fallback copy failed:", e);
      }
      document.body.removeChild(textArea);
    }

    if (success) {
      copyContainer.textContent = " Copied!";
      setTimeout(() => {
        copyContainer.textContent = "⊕";
      }, 1000);
    }
  };
  listItem.append(link, copyContainer);
  publishList.appendChild(listItem);
}

function addPublishError(name, text) {
  const listItem = document.createElement("li");
  listItem.className = "log";
  listItem.textContent = `Error in ${name}: ${text}`;
  publishList.appendChild(listItem);
}

function ipfsToGatewayUrl(ipfsUrl) {
  if (typeof ipfsUrl !== "string") return "";
  const match = ipfsUrl.match(/^ipfs:\/\/([^/?#]+)(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i);
  if (!match) return ipfsUrl;

  const [, cid] = match;
  return `https://${cid}.ipfs.dweb.link/`;
}

async function publishDocument() {
  const markdown = markdownInput.value;
  if (!markdown.trim()) {
    alert("Cannot publish empty document");
    return;
  }
  const protocol = protocolSelect.value;
  const slideDelimiters = /^---$|^<!-- slide -->$/gm;
  const hasSlides = slideDelimiters.test(markdown);
  const useSlides = isSlideMode && hasSlides;
  const html = useSlides ? await buildSlidesHtml(markdown) : await buildPublishHtml(markdown);
  let fileName = "index.html";
  if (protocol === "hyper") {
    const title = titleInput.value.trim();
    if (!title) {
      alert("Please enter a title for your document.");
      return;
    }
    fileName = `${title.replace(/\s+/g, "-").toLowerCase()}.html`;
  }

  showSpinner(true);
  try {
    const blob = new Blob([html], { type: "text/html" });
    const file = new File([blob], fileName, { type: "text/html" });
    await uploadFile(file, normalizePublishVisibility(visibilitySelect.value));
  } catch (error) {
    alert(error.message || "Failed to publish");
  } finally {
    showSpinner(false);
  }
}

async function uploadFile(file, visibility = "public") {
  const protocol = protocolSelect.value;
  const isPrivate = protocol === "hyper" && visibility === "private";

  let url;
  if (protocol === "hyper") {
    const driveUrl = isPrivate ? await getPrivatePublishDrive() : await getOrCreateHyperdrive();
    url = `${driveUrl}${encodeURIComponent(file.name)}`;
  } else {
    url = `ipfs://bafyaabakaieac/${encodeURIComponent(file.name)}?peerskyOrigin=${encodeURIComponent(window.location.href)}`;
  }

  try {
    const response = await fetchWithTimeout(url, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": file.type || "text/html" }
    }, 15000);

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`[uploadFile] Error uploading ${file.name}: ${errorText}`);
      addPublishError(file.name, errorText);
      return;
    }

    const finalUrl = protocol === "hyper" ? url : response.headers.get("Location");
    if (finalUrl) {
      const publishUrl = protocol === "https" ? ipfsToGatewayUrl(finalUrl) : finalUrl;
      addPublishUrl(publishUrl, { isPrivate });
    }
  } catch (error) {
    console.error(`[uploadFile] Error uploading ${file.name}:`, error);
    addPublishError(file.name, error.message);
  }
}

function extractMarkdownFromSlidesHtml(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const slidesContainer = doc.getElementById('slides-container');
  
  if (!slidesContainer) return null;
  
  const slides = slidesContainer.querySelectorAll('.slide');
  if (slides.length === 0) return null;
  
  const slideContents = [];
  slides.forEach(slide => {
    // Get the inner HTML and convert back to markdown
    const slideMarkdown = htmlToMarkdownContent(slide);
    if (slideMarkdown.trim()) {
      slideContents.push(slideMarkdown.trim());
    }
  });
  
  return slideContents.join('\n\n---\n\n');
}

function nodeToMarkdownMath(node, inlinePreferred = false) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return null;
  const texSource = node.getAttribute("data-tex-source");
  let resolvedTex = typeof texSource === "string" ? texSource : null;
  let isBlock = node.classList.contains("katex-block");

  if (!resolvedTex && node.tagName.toLowerCase() === "annotation" && node.getAttribute("encoding") === "application/x-tex") {
    resolvedTex = node.textContent || "";
  }

  if (!resolvedTex && (node.classList.contains("katex") || node.classList.contains("katex-display"))) {
    const annotation = node.querySelector('annotation[encoding="application/x-tex"]');
    if (annotation && annotation.textContent) {
      resolvedTex = annotation.textContent;
      if (node.classList.contains("katex-display")) isBlock = true;
    }
  }

  if (!resolvedTex) return null;

  if (isBlock) {
    return `$$\n${resolvedTex}\n$$`;
  }
  if (inlinePreferred) {
    return `$${resolvedTex}$`;
  }
  return `$$\n${resolvedTex}\n$$`;
}

function htmlToMarkdownContent(element) {
  let result = "";
  
  for (const node of element.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent.trim();
      if (text) result += text + "\n";
    } else if (node.nodeType === Node.COMMENT_NODE) {
      // Preserve HTML comments (speaker notes)
      const comment = node.textContent.trim();
      if (comment) {
        result += `<!-- ${comment} -->\n\n`;
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const mathMarkdown = nodeToMarkdownMath(node, true);
      if (mathMarkdown) {
        if (mathMarkdown.startsWith("$$")) {
          result += `${mathMarkdown}\n\n`;
        } else {
          result += mathMarkdown;
        }
        continue;
      }
      const tag = node.tagName.toLowerCase();
      
      switch (tag) {
        case "h1":
          result += `# ${node.textContent.trim()}\n\n`;
          break;
        case "h2":
          result += `## ${node.textContent.trim()}\n\n`;
          break;
        case "h3":
          result += `### ${node.textContent.trim()}\n\n`;
          break;
        case "h4":
          result += `#### ${node.textContent.trim()}\n\n`;
          break;
        case "h5":
          result += `##### ${node.textContent.trim()}\n\n`;
          break;
        case "h6":
          result += `###### ${node.textContent.trim()}\n\n`;
          break;
        case "p":
          // Check if paragraph contains only inline elements or text
          const pContent = extractInlineContent(node);
          if (pContent.trim()) {
            result += `${pContent}\n\n`;
          }
          break;
        case "ul":
          for (const li of node.querySelectorAll(":scope > li")) {
            result += `- ${li.textContent.trim()}\n`;
          }
          result += "\n";
          break;
        case "ol":
          let index = 1;
          for (const li of node.querySelectorAll(":scope > li")) {
            result += `${index}. ${li.textContent.trim()}\n`;
            index++;
          }
          result += "\n";
          break;
        case "a":
          const href = node.getAttribute("href");
          const text = node.textContent.trim();
          if (href && text) {
            result += `[${text}](${href})`;
          } else {
            result += text;
          }
          break;
        case "img":
          const src = node.getAttribute("src");
          const alt = node.getAttribute("alt") || "";
          if (src) {
            result += `![${alt}](${src})\n\n`;
          }
          break;
        case "pre":
          const codeChild = node.querySelector("code");
          if (codeChild) {
            result += `\`\`\`\n${codeChild.textContent}\n\`\`\`\n\n`;
          } else {
            result += `\`\`\`\n${node.textContent}\n\`\`\`\n\n`;
          }
          break;
        case "code":
          if (node.parentElement?.tagName.toLowerCase() !== "pre") {
            result += `\`${node.textContent}\``;
          }
          break;
        case "blockquote":
          const lines = node.textContent.trim().split("\n");
          result += lines.map(line => `> ${line}`).join("\n") + "\n\n";
          break;
        case "strong":
        case "b":
          result += `**${node.textContent.trim()}**`;
          break;
        case "em":
        case "i":
          result += `*${node.textContent.trim()}*`;
          break;
        case "br":
          result += "\n";
          break;
        default:
          result += htmlToMarkdownContent(node);
      }
    }
  }
  
  return result;
}

function extractInlineContent(element) {
  let result = "";
  
  for (const node of element.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      result += node.textContent;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const mathMarkdown = nodeToMarkdownMath(node, true);
      if (mathMarkdown) {
        result += mathMarkdown;
        continue;
      }
      const tag = node.tagName.toLowerCase();
      
      switch (tag) {
        case "strong":
        case "b":
          result += `**${node.textContent.trim()}**`;
          break;
        case "em":
        case "i":
          result += `*${node.textContent.trim()}*`;
          break;
        case "code":
          result += `\`${node.textContent}\``;
          break;
        case "a":
          const href = node.getAttribute("href");
          const text = node.textContent.trim();
          if (href && text) {
            result += `[${text}](${href})`;
          } else {
            result += text;
          }
          break;
        case "img":
          const src = node.getAttribute("src");
          const alt = node.getAttribute("alt") || "";
          if (src) {
            result += `![${alt}](${src})`;
          }
          break;
        case "br":
          result += "\n";
          break;
        default:
          result += extractInlineContent(node);
      }
    }
  }
  
  return result;
}

function extractMarkdownFromHtml(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  
  // First check if this is a slides HTML
  const slidesMarkdown = extractMarkdownFromSlidesHtml(html);
  if (slidesMarkdown) {
    return slidesMarkdown;
  }
  
  // Helper function to convert HTML elements to markdown
  function htmlToMarkdown(element) {
    if (!element) return "";
    
    let result = "";
    
    for (const node of element.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        result += node.textContent;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const mathMarkdown = nodeToMarkdownMath(node, true);
        if (mathMarkdown) {
          if (mathMarkdown.startsWith("$$")) {
            result += `${mathMarkdown}\n\n`;
          } else {
            result += mathMarkdown;
          }
          continue;
        }
        const tag = node.tagName.toLowerCase();
        
        switch (tag) {
          case "h1":
            result += `# ${node.textContent.trim()}\n\n`;
            break;
          case "h2":
            result += `## ${node.textContent.trim()}\n\n`;
            break;
          case "h3":
            result += `### ${node.textContent.trim()}\n\n`;
            break;
          case "h4":
            result += `#### ${node.textContent.trim()}\n\n`;
            break;
          case "h5":
            result += `##### ${node.textContent.trim()}\n\n`;
            break;
          case "h6":
            result += `###### ${node.textContent.trim()}\n\n`;
            break;
          case "p":
            result += `${htmlToMarkdown(node)}\n\n`;
            break;
          case "strong":
          case "b":
            result += `**${node.textContent.trim()}**`;
            break;
          case "em":
          case "i":
            result += `*${node.textContent.trim()}*`;
            break;
          case "code":
            // Check if it's inside a pre tag (code block)
            if (node.parentElement?.tagName.toLowerCase() === "pre") {
              result += `\`\`\`\n${node.textContent}\n\`\`\`\n\n`;
            } else {
              result += `\`${node.textContent}\``;
            }
            break;
          case "pre":
            // Check if it has a code child
            const codeChild = node.querySelector("code");
            if (codeChild) {
              result += `\`\`\`\n${codeChild.textContent}\n\`\`\`\n\n`;
            } else {
              result += `\`\`\`\n${node.textContent}\n\`\`\`\n\n`;
            }
            break;
          case "ul":
            for (const li of node.querySelectorAll(":scope > li")) {
              result += `- ${htmlToMarkdown(li).trim()}\n`;
            }
            result += "\n";
            break;
          case "ol":
            let index = 1;
            for (const li of node.querySelectorAll(":scope > li")) {
              result += `${index}. ${htmlToMarkdown(li).trim()}\n`;
              index++;
            }
            result += "\n";
            break;
          case "li":
            // Already handled in ul/ol
            result += htmlToMarkdown(node);
            break;
          case "a":
            const href = node.getAttribute("href");
            const text = node.textContent.trim();
            if (href && text) {
              result += `[${text}](${href})`;
            } else {
              result += text;
            }
            break;
          case "img":
            const src = node.getAttribute("src");
            const alt = node.getAttribute("alt") || "";
            if (src) {
              result += `![${alt}](${src})`;
            }
            break;
          case "blockquote":
            const lines = htmlToMarkdown(node).trim().split("\n");
            result += lines.map(line => `> ${line}`).join("\n") + "\n\n";
            break;
          case "hr":
            result += "---\n\n";
            break;
          case "br":
            result += "\n";
            break;
          case "table":
            // Basic table support
            const rows = node.querySelectorAll("tr");
            if (rows.length > 0) {
              for (let i = 0; i < rows.length; i++) {
                const cells = rows[i].querySelectorAll("td, th");
                const cellTexts = Array.from(cells).map(cell => cell.textContent.trim());
                result += `| ${cellTexts.join(" | ")} |\n`;
                
                // Add separator after header row
                if (i === 0 && rows[i].querySelector("th")) {
                  result += `| ${cellTexts.map(() => "---").join(" | ")} |\n`;
                }
              }
              result += "\n";
            }
            break;
          case "footer":
            // Skip footer elements (like the p2pmd footer)
            if (node.classList.contains("p2pmd-footer")) {
              break;
            }
            // Fall through for other footers
          default:
            // For other elements, just process their children
            result += htmlToMarkdown(node);
        }
      }
    }
    
    return result;
  }
  
  // First check if the body contains our rendered markdown structure
  const body = doc.body;
  if (body) {
    // Remove the p2pmd footer if present
    const footer = body.querySelector("footer.p2pmd-footer");
    if (footer) {
      footer.remove();
    }
    
    // Convert the HTML back to markdown
    const markdown = htmlToMarkdown(body).trim();
    if (markdown) return markdown;
  }
  
  // Fallback to plain text extraction if conversion fails
  return doc.body?.textContent?.trim() || "";
}

async function fetchMarkdownFromDweb() {
  const value = fetchCidInput.value.trim();
  if (!value) {
    alert("Please enter an IPFS or Hyper URL.");
    return;
  }
  showSpinner(true);
  try {
    const response = await fetch(value);
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(errorText || "Failed to fetch document");
    }
    const contentType = response.headers.get("content-type") || "";
    let text = "";
    if (contentType.includes("application/json")) {
      const data = await response.json();
      if (typeof data?.content === "string") {
        text = data.content;
      } else {
        text = JSON.stringify(data, null, 2);
      }
    } else {
      text = await response.text();
    }
    const shouldParseHtml =
      contentType.includes("text/html") ||
      text.trim().startsWith("<!DOCTYPE") ||
      text.trim().startsWith("<html");
    const resolvedText = shouldParseHtml ? extractMarkdownFromHtml(text) : text;
    markdownInput.value = resolvedText || "";
    renderPreview();
    scheduleSend();
    scheduleDraftSave();
  } catch (error) {
    alert(error.message || "Failed to fetch document");
  } finally {
    showSpinner(false);
  }
}

function getViewParam() {
  const params = new URLSearchParams(window.location.search);
  return params.get("view");
}

function setView(view) {
  const params = new URLSearchParams(window.location.search);
  if (view === "setup" || view === "onboarding") {
    params.set("view", view);
    params.delete("protocol");
  } else {
    params.delete("view");
    if (protocolSelect) {
      params.set("protocol", protocolSelect.value);
    }
  }
  const base = window.location.pathname + window.location.hash;
  const query = params.toString();
  const nextUrl = query ? `${base}?${query}` : base;
  history.replaceState(null, "", nextUrl);
  if (onboardingPage) onboardingPage.classList.toggle("hidden", view !== "onboarding");
  if (setupPage) setupPage.classList.toggle("hidden", view !== "setup");
  if (editorPage) editorPage.classList.toggle("hidden", view !== "editor");
  if (view === "onboarding") syncOnboardingInput();
}

function setPrivacyChoice(isPrivate) {
  privateMode.checked = isPrivate;
  if (publicMode) publicMode.checked = !isPrivate;
}

// Said on the page, under the join box, as the phone does. Pop-ups for these
// had to be closed before anything else could be done.
function showSetupError(message) {
  if (!setupError) {
    alert(message);
    return;
  }
  setupError.textContent = message;
  setupError.classList.remove("hidden");
}

function clearSetupError() {
  if (!setupError) return;
  setupError.textContent = "";
  setupError.classList.add("hidden");
}

function setLoadingMessage(text) {
  if (!loadingMessage) return;
  loadingMessage.textContent = text || "";
  loadingMessage.classList.toggle("hidden", !text);
}

function syncJoinButton() {
  if (joinRoomButton) joinRoomButton.disabled = !joinRoomKey.value.trim();
}

function syncSetupName() {
  if (setupName) setupName.textContent = getDisplayName();
}

// Private by default: a private note's key is a secret, so finding the note
// on the DHT is no way in, and any of your devices can host it.
function resetNetworkSettingsOnCreate() {
  setPrivacyChoice(true);
  udpMode.checked = false;
  localHostInput.value = "127.0.0.1";
  localPortInput.value = "";
}

createRoomButton.addEventListener("click", () => {
  if (!ensureProfileBeforeRoomAction()) return;
  clearSetupError();
  if (!newNoteDialog?.showModal) {
    createRoom();
    return;
  }
  // Private each time, as on the phone, whatever the last note was.
  setPrivacyChoice(true);
  newNoteDialog.showModal();
  privateMode.focus();
});
newNoteForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  newNoteDialog.close();
  createRoom();
});
newNoteCancel?.addEventListener("click", () => newNoteDialog.close());

joinRoomKey.addEventListener("input", () => {
  syncJoinButton();
  clearSetupError();
});
pasteRoomKeyButton?.addEventListener("click", async () => {
  clearSetupError();
  try {
    const text = (await navigator.clipboard.readText()).trim();
    if (!text) throw new Error("empty");
    joinRoomKey.value = text;
    syncJoinButton();
    joinRoomButton?.focus();
  } catch {
    showSetupError("There is no note key to paste. Copy one first, or type it in.");
    joinRoomKey.focus();
  }
});

changeNameButton?.addEventListener("click", () => {
  setupNameInput.value = getDisplayName();
  setupNameRow.classList.add("hidden");
  setupNameForm.classList.remove("hidden");
  setupNameInput.focus();
  setupNameInput.select();
});
cancelNameButton?.addEventListener("click", () => {
  setupNameForm.classList.add("hidden");
  setupNameRow.classList.remove("hidden");
});
setupNameForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!saveDisplayName(setupNameInput.value || "")) {
    setupNameInput.focus();
    return;
  }
  syncSetupName();
  syncOnboardingInput();
  setupNameForm.classList.add("hidden");
  setupNameRow.classList.remove("hidden");
});
// A new search starts on its first page.
roomHistorySearch?.addEventListener("input", () => {
  recentPage = 1;
  renderRecentRooms();
});
roomHistoryPrev?.addEventListener("click", () => {
  recentPage -= 1;
  renderRecentRooms();
});
roomHistoryNext?.addEventListener("click", () => {
  recentPage += 1;
  renderRecentRooms();
});

joinForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!ensureProfileBeforeRoomAction()) return;
  clearSetupError();
  const key = normalizeRoomKey(joinRoomKey.value);
  if (!key) {
    showSetupError("Please enter a valid hs:// key.");
    return;
  }
  if (!validateRoomKey(key)) {
    return;
  }
  const storedState = resolveRoomState(key) || {};
  if (storedState.host) localHostInput.value = storedState.host;
  if (storedState.port) localPortInput.value = storedState.port;
  if (typeof storedState.secure === "boolean") setPrivacyChoice(storedState.secure);
  if (typeof storedState.udp === "boolean") udpMode.checked = storedState.udp;
  joinRoom(key, storedState);
});
disconnectButton.addEventListener("click", disconnectRoom);

if (onboardingSubmitButton) {
  onboardingSubmitButton.addEventListener("click", async () => {
    const nextName = saveDisplayName(onboardingNameInput?.value || "");
    if (!nextName) {
      alert("Please enter your username to continue.");
      if (onboardingNameInput) onboardingNameInput.focus();
      return;
    }
    syncOnboardingInput();
    syncSetupName();
    setView("setup");
    await loadRecentRooms();
    await openPendingFile();
  });
}

if (onboardingNameInput) {
  onboardingNameInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    onboardingSubmitButton?.click();
  });
}

window.addEventListener("storage", (event) => {
  if (event?.key !== DISPLAY_NAME_KEY) return;
  syncLocalLineAttributionNames();
  schedulePresenceSend(true);
});

if (copyRoomKey) {
  copyRoomKey.style.cursor = "pointer";
  copyRoomKey.addEventListener("click", async () => {
    const key = roomKeyLabel.textContent;
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key);
      copyRoomKey.textContent = "Copied!";
      setTimeout(() => { copyRoomKey.textContent = "⊕"; }, 1000);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = key;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      copyRoomKey.textContent = "Copied!";
      setTimeout(() => { copyRoomKey.textContent = "⊕"; }, 1000);
    }
  });
}

markdownInput.addEventListener("input", () => {
  isLocalTyping = true;
  scheduleTypingReset();
  scheduleRender();
  scheduleSend();
  scheduleDraftSave();
  schedulePresenceSend();
});

markdownInput.addEventListener("paste", (event) => {
  const pastedText = event?.clipboardData?.getData("text/plain") || "";
  if (!pastedText) return;

  const text = markdownInput.value || "";
  const offset = Number.isFinite(markdownInput.selectionStart) ? markdownInput.selectionStart : 0;
  const before = text.slice(0, Math.min(offset, text.length));
  const insertionAtLineStart = isOffsetAtLineStart(text, offset);
  const startsWithNewline = pastedText.startsWith("\n");
  const endsWithNewline = pastedText.endsWith("\n");
  let startLine = 1;
  for (const ch of before) if (ch === "\n") startLine += 1;
  if (!insertionAtLineStart && startsWithNewline) startLine += 1;

  let pastedLineCount = countLineBreaks(pastedText) + (endsWithNewline ? 0 : 1);
  if (!insertionAtLineStart && startsWithNewline) pastedLineCount -= 1;
  pastedLineCount = Math.max(1, pastedLineCount);
  const endLine = startLine + pastedLineCount - 1;

  setTimeout(() => {
    attributeLocalLineRange(startLine, endLine);
    schedulePresenceSend(true);
  }, 0);
});

markdownInput.addEventListener("click", () => {
  refreshLocalLineAttribution();
  schedulePresenceSend();
});

markdownInput.addEventListener("keyup", () => {
  refreshLocalLineAttribution();
  schedulePresenceSend();
});

markdownInput.addEventListener("select", () => {
  refreshLocalLineAttribution();
  schedulePresenceSend();
});

markdownInput.addEventListener("focus", () => {
  refreshLocalLineAttribution();
  schedulePresenceSend(true);
});

markdownInput.addEventListener("blur", () => {
  isLocalTyping = false;
  schedulePresenceSend(true);
});

window.addEventListener(LATEX_MODE_SYNC_EVENT, (event) => {
  const enabled = event?.detail?.enabled;
  if (typeof enabled !== "boolean") return;
  if (currentRole === "host") {
    publishLatexModeToRoomSettings(enabled);
  }
  schedulePresenceSend(true);
});

markdownInput.addEventListener("dragover", (e) => {
  const hasFiles = e.dataTransfer?.types?.includes("Files");
  if (!hasFiles) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
});

function compressImage(file) {
  const SKIP_TYPES = ["image/gif", "image/svg+xml"];
  if (SKIP_TYPES.includes(file.type)) return Promise.resolve(file);
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const MAX_W = 1920;
      let { width, height } = img;
      if (width <= MAX_W && file.size < 500 * 1024) {
        resolve(file);
        return;
      }
      if (width > MAX_W) {
        height = Math.round(height * (MAX_W / width));
        width = MAX_W;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(img, 0, 0, width, height);
      const outType = file.type === "image/png" ? "image/webp" : (file.type || "image/jpeg");
      canvas.toBlob(
        (blob) => {
          if (blob && blob.size < file.size) {
            const ext = outType === "image/webp" ? ".webp" : (file.name.match(/\.[^.]+$/)?.[0] || ".jpg");
            const newName = file.name.replace(/\.[^.]+$/, ext);
            resolve(new File([blob], newName, { type: outType }));
          } else {
            resolve(file);
          }
        },
        outType,
        0.8
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

// Dropped media lands on the same hyperdrive the room already uses, under a
// unique name so two drops of the same filename cannot overwrite each other.
async function uploadMediaToHyperdrive(file) {
  const driveUrl = await withTimeout(
    getOrCreateHyperdrive(DRIVE_LOOKUP_TIMEOUT_MS),
    DRIVE_LOOKUP_TIMEOUT_MS + 1000,
    "Hyperdrive lookup"
  );
  console.info("[p2pmd] media drive:", driveUrl);
  const base = driveUrl.endsWith("/") ? driveUrl : `${driveUrl}/`;
  const safeName = file.name.replace(/[^a-z0-9._-]+/gi, "-").replace(/^[-.]+/, "") || "image";
  const unique = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const url = `${base}media/${unique}-${encodeURIComponent(safeName)}`;

  console.info("[p2pmd] media PUT:", url, file.size, "bytes");
  const response = await withTimeout(
    fetchWithTimeout(url, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": file.type || "application/octet-stream" }
    }, MEDIA_UPLOAD_TIMEOUT_MS),
    MEDIA_UPLOAD_TIMEOUT_MS + 1000,
    "Hyperdrive upload"
  );
  console.info("[p2pmd] media PUT status:", response.status);

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Hyperdrive upload failed (${response.status}) ${detail}`.trim());
  }
  return url;
}

markdownInput.addEventListener("drop", async (e) => {
  // Read only while the host is away or Local AI writes: a picture
  // dropped then would go in around text that is not the note's.
  if (markdownInput.readOnly) {
    if (e.dataTransfer?.files?.length) e.preventDefault();
    return;
  }
  const files = e.dataTransfer?.files;
  if (!files || files.length === 0) return;
  const imageFiles = Array.from(files).filter((f) => f.type.startsWith("image/"));
  if (imageFiles.length === 0) return;
  e.preventDefault();

  for (const file of imageFiles) {
    const uid = `uploading-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const placeholder = `![Uploading ${file.name}...](${uid})`;
    const cursorPos = markdownInput.selectionStart;
    const before = markdownInput.value.substring(0, cursorPos);
    const after = markdownInput.value.substring(markdownInput.selectionEnd);
    markdownInput.value = before + placeholder + after;
    markdownInput.selectionStart = markdownInput.selectionEnd = cursorPos + placeholder.length;
    renderPreview();

    // A peer edit landing mid-upload replaces the whole textarea, taking the
    // placeholder with it. Say so rather than dropping the image silently.
    const settlePlaceholder = (markdown) => {
      if (!markdownInput.value.includes(placeholder)) {
        console.warn("[p2pmd] placeholder for", file.name, "vanished mid-upload:", markdown);
        return false;
      }
      // Replacer function, so a "$" in the filename is not read as a
      // substitution pattern.
      markdownInput.value = markdownInput.value.replace(placeholder, () => markdown);
      return true;
    };

    try {
      // Compression is best-effort: a decode that never settles must not hold
      // the upload hostage, so fall back to the original bytes.
      const compressed = await withTimeout(
        compressImage(file),
        MEDIA_COMPRESS_TIMEOUT_MS,
        "Image compression"
      ).catch((err) => {
        console.warn("[p2pmd] compression skipped for", file.name, err);
        return file;
      });
      const mediaUrl = await uploadMediaToHyperdrive(compressed);
      const altText = file.name.replace(/\.[^.]+$/, "");
      settlePlaceholder(`![${altText}](${mediaUrl})`);
    } catch (err) {
      console.error("[p2pmd] Image upload failed:", err);
      settlePlaceholder(`![Upload failed: ${file.name}]()`);
    }

    renderPreview();
    scheduleSend();
    scheduleDraftSave();
  }
});

if (titleInput) {
  titleInput.addEventListener("input", () => {
    scheduleDraftSave();
  });
}

visibilitySelect.addEventListener("change", updateVisibilityHelp);
updateVisibilityHelp();

protocolSelect.addEventListener("change", () => {
  toggleTitleInput();
  safeLocalStorageSet("lastProtocol", protocolSelect.value);
  updateSelectorURL();
  scheduleDraftSave();
});
publishButton.addEventListener("click", publishDocument);
exportHtmlButton.addEventListener("click", exportAsHtml);
exportPdfButton.addEventListener("click", exportToPdf);
exportSlidesButton.addEventListener("click", exportAsSlides);
window.autoRenderSlides = autoRenderSlides;
window.exitSlideMode = exitSlideMode;
window.attributeLocalLineRange = attributeLocalLineRange;
window.isSlideMode = false;

Object.defineProperty(window, 'isSlideMode', {
  get: () => isSlideMode,
  set: (value) => { isSlideMode = value; }
});

viewSlidesButton.addEventListener("click", () => {
  if (isSlideMode) {
    exitSlideMode();
    renderPreview();
  } else {
    viewAsSlides();
  }
});

markdownInput.addEventListener('click', () => {
  if (isSlideMode) {
    const slideIndex = getCursorSlideIndex();
    if (slideIndex !== currentSlideIndex && slideIndex < slidesData.length) {
      showInlineSlide(slideIndex);
    }
  }
});

markdownInput.addEventListener('keyup', () => {
  if (isSlideMode) {
    const slideIndex = getCursorSlideIndex();
    if (slideIndex !== currentSlideIndex && slideIndex < slidesData.length) {
      showInlineSlide(slideIndex);
    }
  }
});
fullPreviewButton.addEventListener("click", openFullPreview);

document.addEventListener("keydown", (e) => {
  if (!isSlideMode) return;
  const move = slideKeyFor(e);
  if (!move) return;
  if (move !== "exit") e.preventDefault();
  if (move === "previous") prevInlineSlide();
  else if (move === "next") nextInlineSlide();
  else if (move === "first") showInlineSlide(0);
  else if (move === "last") showInlineSlide(slidesData.length - 1);
  else exitSlideMode();
});
if (clearDraftButton) {
  clearDraftButton.addEventListener("click", async () => {
    if (!canEdit()) return;
    markdownInput.value = "";
    if (titleInput) titleInput.value = "";
    renderPreview();
    lastDraftPayload = null;
    lastSavedContent = "";
    if (currentRoomKey) {
      saveRoomDraft(currentRoomKey, "");
      safeLocalStorageRemove(`${ROOM_CONTENT_PREFIX}${currentRoomKey}`);
    }
    await clearDraft();
    await postContentNow();
  });
}
fetchButton.addEventListener("click", fetchMarkdownFromDweb);

toggleTitleInput();
updateSelectorURL();
initMarkdown();
initToolbar();

let recentRooms = [];
// The page of the list in sight, from 1.
let recentPage = 1;

async function loadRecentRooms() {
  if (!roomHistoryList) return;
  const states = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const storageKey = localStorage.key(i);
      if (!storageKey?.startsWith(ROOM_STATE_PREFIX)) continue;
      try {
        states.push(JSON.parse(localStorage.getItem(storageKey)));
      } catch {
        // Skip an entry that does not read.
      }
    }
  } catch (error) {
    console.error("[loadRecentRooms] Error:", error);
  }

  // A key tells you nothing about which note it is. The text is already
  // cached per note, so name it after its own heading instead. Display only:
  // the key is still what opens it, and it stays in the tooltip.
  recentRooms = collectRecentNotes(states).map((note) => {
    let label = "";
    try {
      const content = localStorage.getItem(`${ROOM_CONTENT_PREFIX}${note.key}`);
      if (content) label = describeP2pmdNote(content).label;
    } catch {
      // An unreadable cache just means the key is shown, as it was before.
    }
    return { ...note, label };
  });
  renderRecentRooms();
}

// Built as nodes rather than markup. The name comes out of a document that
// anyone sharing the note can write, and textContent cannot be talked into
// treating it as HTML.
function renderRecentRooms() {
  if (!roomHistoryList) return;
  const shown = filterRecentNotes(recentRooms, roomHistorySearch?.value);
  // Ten at a time past ten, with Previous and Next, rather than a long list.
  const view = pageOfNotes(shown, recentPage);
  recentPage = view.page;
  roomHistory?.classList.toggle("hidden", recentRooms.length === 0);
  roomHistorySearch?.classList.toggle("hidden", recentRooms.length <= RECENT_SEARCH_AFTER);
  roomHistoryEmpty?.classList.toggle("hidden", shown.length > 0 || recentRooms.length === 0);
  roomHistoryPages?.classList.toggle("hidden", view.pages <= 1);
  if (roomHistoryPrev) roomHistoryPrev.disabled = view.page <= 1;
  if (roomHistoryNext) roomHistoryNext.disabled = view.page >= view.pages;
  if (roomHistoryPage) roomHistoryPage.textContent = `${view.page} of ${view.pages}`;
  roomHistoryList.replaceChildren(...view.notes.map((note) => {
    const name = note.label || shortNoteKey(note.key);
    const isPrivate = isPrivateNoteKey(note.key);
    const action = note.hosted ? "Reopen" : "Join";

    const row = document.createElement("button");
    row.type = "button";
    row.className = "history-row";
    row.title = note.key;
    row.setAttribute("aria-label", `${action} ${isPrivate ? "private" : "public"} note ${name}`);
    const icon = document.createElement("span");
    icon.className = "setup-icon";
    icon.innerHTML = isPrivate ? SETUP_ICONS.shield : SETUP_ICONS.globe;
    const label = document.createElement("span");
    label.className = "history-name";
    label.textContent = name;
    const actionLabel = document.createElement("span");
    actionLabel.className = "history-action";
    actionLabel.textContent = action;
    row.append(icon, label, actionLabel);
    row.addEventListener("click", () => {
      joinRoomKey.value = note.key;
      syncJoinButton();
      joinForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    const forget = document.createElement("button");
    forget.type = "button";
    forget.className = "history-forget";
    forget.textContent = "×";
    forget.title = "Remove from this list";
    forget.setAttribute("aria-label", `Remove ${name} from this list`);
    forget.addEventListener("click", () => forgetRecentRoom(note, name));

    const item = document.createElement("div");
    item.className = "history-item";
    item.append(row, forget);
    return item;
  }));
}

// Off the list only, as on the phone: the note, its copy and what this
// computer knows about hosting it stay, and opening it again lists it again.
function forgetRecentRoom(note, name) {
  if (!confirm(`"${name}" goes off this list. The note itself stays in the room and in Settings > P2P Data.`)) return;
  for (const candidate of getRoomKeyCandidates(note.key)) {
    const storageKey = `${ROOM_STATE_PREFIX}${candidate}`;
    try {
      const state = JSON.parse(safeLocalStorageGet(storageKey) || "null");
      if (state) safeLocalStorageSet(storageKey, JSON.stringify({ ...state, hiddenFromRecents: true }));
    } catch {}
  }
  recentRooms = recentRooms.filter((room) => room.key !== note.key);
  renderRecentRooms();
}

// A file opened with P2PMD from the computer's file manager, as ?open=<id>:
// a new private note with its text. Taken off the address, so a reload does not
// ask for it again; the browser hands each file over once anyway.
let pendingOpenedFile = "";

function takeOpenParam() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has("open")) return "";
  const id = params.get("open") || "";
  params.delete("open");
  const base = window.location.pathname + window.location.hash;
  const query = params.toString();
  history.replaceState(null, "", query ? `${base}?${query}` : base);
  return /^[0-9a-f]{32}$/.test(id) ? id : "";
}

async function openPendingFile() {
  const id = pendingOpenedFile;
  pendingOpenedFile = "";
  if (!id) return;
  setPrivacyChoice(true);
  await createRoom({ openedFile: id });
}

// The note a link brought, as ?join=hs://..., taken off the address so a reload
// does not bring it back. Empty for none, or for one that is no note key.
function takeJoinParam() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has("join")) return "";
  const key = canonicalNoteKey(params.get("join") || "");
  params.delete("join");
  const base = window.location.pathname + window.location.hash;
  const query = params.toString();
  history.replaceState(null, "", query ? `${base}?${query}` : base);
  return key;
}

for (const icon of document.querySelectorAll(".setup-icon[data-icon]")) {
  icon.innerHTML = SETUP_ICONS[icon.dataset.icon] || "";
}

(async () => {
  showSetupBootScreen();
  syncOnboardingInput();
  syncSetupName();
  try {
    pendingOpenedFile = takeOpenParam();
    if (pendingOpenedFile) {
      await loadRecentRooms();
      // A name first, the first time, as for any note; the file waits.
      if (!hasDisplayName()) {
        setView("onboarding");
        if (onboardingNameInput) onboardingNameInput.focus();
        return;
      }
      setView("setup");
      await openPendingFile();
      return;
    }
    // An hs:// link opened elsewhere, as in a chat: the key goes in the join
    // box, and pressing Join is the one step left, as on the phone.
    const joinKey = takeJoinParam();
    if (joinKey) {
      joinRoomKey.value = joinKey;
      syncJoinButton();
      await loadRecentRooms();
      if (!hasDisplayName()) {
        setView("onboarding");
        if (onboardingNameInput) onboardingNameInput.focus();
        return;
      }
      setView("setup");
      document.getElementById("join-room")?.focus();
      return;
    }
    const viewParam = getViewParam();
    const stateFromUrl = readRoomStateFromUrl();
    
    if (viewParam === "setup" || viewParam === "onboarding" || !stateFromUrl?.key || !hasDisplayName()) {
      await loadRecentRooms();
    }
    
    const state = stateFromUrl;
    if (!hasDisplayName()) {
      setView("onboarding");
      if (onboardingNameInput) onboardingNameInput.focus();
      return;
    }
    if (viewParam === "onboarding") {
      setView("setup");
      return;
    }
    if (viewParam === "setup") {
      setView("setup");
      return;
    }
    if (!state?.key) {
      setView("setup");
      return;
    }
    if (!validateRoomKey(state.key)) {
      setView("setup");
      return;
    }
    
    // If we just created this room, don't rejoin - server is already running
    if (justCreatedRoom && currentRoomKey === state.key) {
      setView("editor");
      return;
    }
    
    // If we're already connected to this room, don't rejoin - just restore the UI state
    if (currentRoomKey === state.key && currentRoomUrl) {
      setView("editor");
      joinRoomKey.value = state.key;
      if (state.host) localHostInput.value = state.host;
      if (state.port) localPortInput.value = state.port;
      if (typeof state.secure === "boolean") setPrivacyChoice(state.secure);
      if (typeof state.udp === "boolean") udpMode.checked = state.udp;
      updateRoomStatus({ key: state.key, localUrl: state.localUrl });
      return;
    }
    
    setView("editor");
    joinRoomKey.value = state.key;
    if (state.host) localHostInput.value = state.host;
    if (state.port) localPortInput.value = state.port;
    if (typeof state.secure === "boolean") setPrivacyChoice(state.secure);
    if (typeof state.udp === "boolean") udpMode.checked = state.udp;
    await joinRoom(state.key, state);
  } finally {
    hideSetupBootScreen();
    void moveOldNoteCopies();
  }
})();
