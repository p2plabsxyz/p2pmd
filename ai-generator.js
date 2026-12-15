import {
  markdownInput,
  toggleAiButton,
  aiContainer,
  aiPromptBox,
  generateButton,
  sendPromptButton,
  aiModelSlot,
  aiStatus,
  aiAnswer,
  aiAnswerLabel,
  aiAnswerText,
  copyAiAnswerButton,
  insertAiAnswerButton,
  showAiLog,
  aiLogDialog,
  aiLogs,
  closeAiLog,
  clearDraftButton,
  titleInput
} from "./common.js";
import { renderPreview, editorOffsetTop } from "./noteEditor.js";
import { setAiCursor } from "./cursorOverlay.js";
import { attributeLocalWholeDocument, scheduleSend, scheduleDraftSave, startAiWriting, showAiText, endAiWriting, currentNoteKey } from "./p2p.js";
import { stripThink, countWords, failedText, deltaParts, errorText, needsSettings, modeFor, isQuestion, wantsSlides, formatFor, makesOver, hasSlideMarks, hasPaperMark, withoutSlideMarks, toSlides, toPaper, withoutChatter, buildMessages, EDIT_SLIDES, NOTE_ANSWER_TOKENS, noteForQuestion, noteRoom } from "./ai-text.js";
import { isUntouchedTemplate } from "./templates.js";
import { streamChat, whenSent, combinePrompts, waitStatus, sendsPrompt } from "./ai-run.js";
import { createModelMenu, routeText, routeModel, memoryInUse, movedText } from "./model-menu.js";
import { editScope, editMessages, planEdit, hunksFor, placeHunk, undoHunks, editSummary, asksForLess, editTokens, titleLine, asksToAddOnly, addsAtStart, editProgress, appliedWords, EDIT_PRESENCE_PENALTY } from "./ai-edit.js";
import { createJobStore, dropStoppedBefore, jobsKey, newJobId, stoppedText, holdJob, recoverFree } from "./ai-job.js";
import { findLoop, LOOP_CHECK_CHARS, LOOP_STOPPED } from "./ai-loop.js";
import { CONTEXT_ENTRIES, askDevices, devicesContext, dropRecordsBefore, memoryContext, newsContext, memoryRecord, memoryKey, readRecord, writeRecord, memoryNews } from "./ai-memory.js";
import { historyRows, promptLine, resultOf, useBlocked } from "./ai-history.js";

const APP_ID = "p2pmd";
const AI_PROMPT_STORAGE = "p2pmd-ai-prompt";
const SETTINGS_URL = "peersky://settings/llm";
const GENERATE_TITLE = "Generate (Enter)";
const MODE_LABELS = {
  new: "Generate new",
  edit: "Edit draft",
  question: "Question (draft unchanged)"
};
// How often AI memory is looked at for news about the note, at most.
const NEWS_EVERY_MS = 10_000;

const storage = (() => { try { return window.localStorage; } catch { return null; } })();

try {
  // What was left in the box, empty too once a run took it.
  const saved = localStorage.getItem(AI_PROMPT_STORAGE);
  if (saved != null) aiPromptBox.value = saved;
} catch { }

aiPromptBox.addEventListener("input", () => {
  try { localStorage.setItem(AI_PROMPT_STORAGE, aiPromptBox.value.trim()); }
  catch { }
  if (promptMissing) setStatus("");
  showSendButton();
});

// The model the prompts go to, picked under the prompt. When the one picked
// is gone, the status says so, during a run until its first words.
const picker = createModelMenu({
  appId: APP_ID,
  mount: aiModelSlot,
  onNotice: (text) => {
    if (!job) return setStatus(text);
    job.notice = text;
    job.showWorking?.();
  }
});

function setPanelOpen(open) {
  aiContainer.classList.toggle("hidden", !open);
  toggleAiButton.setAttribute("aria-expanded", String(open));
  if (!open) return;
  hideDone();
  aiPromptBox.focus();
  picker.refresh();
  checkMemoryNews();
}

toggleAiButton.addEventListener("click", () => setPanelOpen(aiContainer.classList.contains("hidden")));
// AI turned off in PeerSky's Settings: Local AI is hidden (styles.css),
// and what was open of it closes, History too. PeerSky stops a run that
// was going.
document.addEventListener("peersky-ai-change", () => {
  if (document.documentElement.dataset.peerskyAi !== "off") return;
  setPanelOpen(false);
  hideDone();
  if (aiLogDialog.open) aiLogDialog.close();
  if (historyDialog?.open) historyDialog.close();
});
showAiLog.addEventListener("click", () => aiLogDialog.showModal());
closeAiLog.addEventListener("click", () => aiLogDialog.close());
closeOnBackdrop(aiLogDialog);

// A click on the dimmed page around a dialog closes it, as Escape does.
function closeOnBackdrop(dialog) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

function closeButton(label, className = "ai-dialog-close") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.setAttribute("aria-label", label);
  button.title = label;
  return button;
}

function settingsLink() {
  const link = document.createElement("a");
  link.href = SETTINGS_URL;
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = "Open Settings > AI / LLMs";
  return link;
}

async function memoryEnabled() {
  if (!window.llmMemory) return false;
  try { return !!(await window.llmMemory.isEnabled()); } catch { return false; }
}

// Clear memory in Settings > AI / LLMs clears what Local AI kept in this
// page's own storage too, which PeerSky cannot reach: the stopped runs of
// every note, with their prompts and the words so far, and what a note
// keeps of the memory it was written with. PeerSky says when memory was
// last cleared; what is from before goes, as the page loads and each time
// History opens.
async function forgetCleared() {
  let at = 0;
  try { at = Number(await window.llmMemory?.clearedAt?.(APP_ID)) || 0; } catch { }
  if (!(at > 0)) return;
  dropStoppedBefore(storage, APP_ID, at);
  dropRecordsBefore(storage, APP_ID, at);
}
forgetCleared();

// ---- The note open now ----

// Its key, and its runs: the one going and the ones that stopped (ai-job.js).
let noteKey = "";
let jobs = null;

// ---- History ----

// The run going now is on top, marked In progress, and opens the panel as
// it is. Any other item opens as a view in the dialog, never into the note:
// Use this puts it in, as one change Undo takes back, and never while a run
// goes. Back to current leaves the note and the run as they are.
const historyButton = document.createElement("button");
historyButton.type = "button";
historyButton.className = "bar-button quiet";
historyButton.textContent = "History";
document.getElementById("ai-buttons")?.appendChild(historyButton);

let historyDialog = null;
let historyList = null;
let historyView = null;
// The item open in the view: { text, retry } or null for the list.
let viewing = null;
// Each draw of the list or a view, so an older one still loading never
// draws over a newer one.
let historyDraw = 0;
// The In progress card's line that says what the run is doing.
let runningMeta = null;

function ensureHistoryDialog() {
  if (historyDialog) return historyDialog;
  historyDialog = document.createElement("dialog");
  historyDialog.className = "ai-dialog ai-history-dialog";
  historyDialog.setAttribute("aria-labelledby", "mdHistoryTitle");

  const header = document.createElement("div");
  header.className = "ai-dialog-head";
  const title = document.createElement("h2");
  title.id = "mdHistoryTitle";
  title.textContent = "AI history";
  const closeBtn = closeButton("Close");
  closeBtn.addEventListener("click", () => historyDialog.close());
  header.append(title, closeBtn);

  historyList = document.createElement("div");
  historyList.id = "mdHistoryList";
  historyList.className = "ai-history-list";

  historyView = document.createElement("div");
  historyView.id = "mdHistoryView";
  historyView.className = "ai-history-view";
  historyView.hidden = true;
  historyView.append(
    historyElement("button", "ai-text-button ai-history-back", "All history"),
    historyElement("p", "ai-history-when"),
    historyElement("h3", "", "Prompt"),
    historyElement("p", "ai-history-view-prompt"),
    historyElement("h3", "ai-history-text-label"),
    historyElement("div", "ai-history-view-text"),
    historyElement("p", "ai-history-hint")
  );
  historyView.querySelector(".ai-history-view-text").tabIndex = 0;
  const viewActions = historyElement("div", "ai-history-view-actions");
  viewActions.append(
    historyElement("button", "bar-button primary ai-history-use", "Use this"),
    historyElement("button", "bar-button ai-history-copy", "Copy"),
    historyElement("button", "bar-button quiet ai-history-current", "Back to current")
  );
  historyView.append(viewActions);
  historyView.querySelector(".ai-history-back").addEventListener("click", () => renderHistory());
  historyView.querySelector(".ai-history-current").addEventListener("click", backToCurrent);
  historyView.querySelector(".ai-history-use").addEventListener("click", () => {
    if (!viewing) return;
    if (viewing.retry) retryFromHistory(viewing.retry);
    else useFromHistory(viewing.text);
  });
  const copy = historyView.querySelector(".ai-history-copy");
  copy.addEventListener("click", async () => {
    const copied = await copyText(viewing?.text || "");
    copy.textContent = copied ? "Copied" : "Could not copy";
    setTimeout(() => { copy.textContent = "Copy"; }, 1500);
  });

  historyDialog.append(header, historyList, historyView);
  closeOnBackdrop(historyDialog);
  // Closed any way, it opens on the list next time. The event comes a
  // moment later: not when it was opened again meanwhile.
  historyDialog.addEventListener("close", () => {
    if (historyDialog.open) return;
    viewing = null;
    runningMeta = null;
  });
  document.body.appendChild(historyDialog);
  return historyDialog;
}

// A part of the History view, its words as text.
function historyElement(tag, className, text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (tag === "button") node.type = "button";
  if (text) node.textContent = text;
  return node;
}

function historyMessage(...parts) {
  const msg = document.createElement("p");
  msg.className = "ai-dialog-empty";
  msg.append(...parts);
  return msg;
}

function historyCard(promptText, meta, onOpen, { onDelete = null, extra = null, badge = "" } = {}) {
  const card = document.createElement("div");
  card.className = "ai-history-item";
  card.tabIndex = 0;
  card.setAttribute("role", "button");
  const titleDiv = document.createElement("div");
  titleDiv.className = "ai-history-prompt";
  if (badge) {
    const mark = document.createElement("span");
    mark.className = "ai-history-badge";
    mark.textContent = badge;
    titleDiv.append(mark, " ");
  }
  titleDiv.append(promptLine(promptText));
  const metaDiv = document.createElement("div");
  metaDiv.className = "ai-history-time";
  metaDiv.textContent = meta;
  card.addEventListener("click", (ev) => {
    if (ev.target.closest(".history-del-btn, .ai-text-button")) return;
    onOpen();
  });
  card.addEventListener("keydown", (ev) => {
    if (ev.target !== card || (ev.key !== "Enter" && ev.key !== " ")) return;
    ev.preventDefault();
    onOpen();
  });
  const cardInfo = document.createElement("div");
  cardInfo.className = "ai-history-text";
  cardInfo.append(titleDiv, metaDiv);
  if (extra) cardInfo.append(extra);
  card.append(cardInfo);
  if (onDelete) {
    const delBtn = closeButton("Delete", "ai-dialog-close history-del-btn");
    delBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onDelete(card);
    });
    card.append(delBtn);
  }
  return card;
}

function dropCard(card) {
  card.remove();
  if (!historyList.querySelector(".ai-history-item")) historyList.replaceChildren(historyMessage("No history yet."));
}

function cardFor(row) {
  if (row.kind === "running") {
    const card = historyCard(row.prompt, row.status || "Starting…", backToCurrent, { badge: "In progress" });
    card.classList.add("running");
    runningMeta = card.querySelector(".ai-history-time");
    return card;
  }
  if (row.kind === "stopped") {
    const stoppedJob = row.job;
    // Runs that stopped before their end, this note's only: never in AI
    // memory, kept here with what they got to.
    const retryButton = document.createElement("button");
    retryButton.type = "button";
    retryButton.className = "ai-text-button";
    retryButton.textContent = "Retry";
    retryButton.disabled = !!job;
    if (job) retryButton.title = "Wait for the run going now to end";
    retryButton.addEventListener("click", (ev) => {
      ev.stopPropagation();
      retryFromHistory(stoppedJob);
    });
    const actions = document.createElement("div");
    actions.className = "ai-history-actions";
    actions.append(retryButton);
    return historyCard(
      combinePrompts(stoppedJob.prompts),
      `${stoppedText(stoppedJob)} ${capitalized(relTime(stoppedJob.endedAt || stoppedJob.ts))}`,
      () => showStoppedView(stoppedJob),
      {
        onDelete: (card) => {
          jobs?.drop(stoppedJob.id);
          dropCard(card);
        },
        extra: actions
      }
    );
  }
  const entry = row.entry;
  return historyCard(entry.content, relTime(entry.ts), () => showMemoryView(entry), {
    onDelete: async (card) => {
      if (!window.llmMemory) return;
      try { await window.llmMemory.clear({ sessionId: entry.sessionId }); } catch {}
      dropCard(card);
    }
  });
}

// The list as it is now: the run going, the stopped ones, then memory.
async function renderHistory({ loading = false } = {}) {
  const draw = ++historyDraw;
  viewing = null;
  historyView.hidden = true;
  historyList.hidden = false;
  if (loading) historyList.replaceChildren(historyMessage("Loading…"));
  await forgetCleared();
  const enabled = await memoryEnabled();
  let entries = [];
  if (enabled) {
    try { entries = await window.llmMemory.list({ appId: APP_ID, limit: 200 }); }
    catch { entries = []; }
  }
  if (draw !== historyDraw || !historyDialog.open) return;
  runningMeta = null;
  const rows = historyRows({
    running: job ? { prompt: combinePrompts(job.prompts), status: job.status } : null,
    stopped: jobs ? jobs.list().stopped : [],
    entries
  });
  const cards = rows.map(cardFor);
  if (!enabled) cards.push(historyMessage("Memory is off. Turn it on in ", settingsLink(), " to keep a history."));
  else if (!rows.length) cards.push(historyMessage("No history yet."));
  historyList.replaceChildren(...cards);
}

// One item, beside the note: its prompt and what it made, to read, copy,
// or put into the note.
function showView({ when, prompt, label, text, retry = null }) {
  historyDraw++;
  runningMeta = null;
  viewing = { text, retry };
  historyView.querySelector(".ai-history-when").textContent = when;
  historyView.querySelector(".ai-history-view-prompt").textContent = prompt;
  historyView.querySelector(".ai-history-text-label").textContent = label;
  const box = historyView.querySelector(".ai-history-view-text");
  box.textContent = text || "Nothing was written.";
  box.scrollTop = 0;
  historyView.querySelector(".ai-history-use").textContent = retry ? "Retry" : "Use this";
  refreshView();
  historyList.hidden = true;
  historyView.hidden = false;
  historyView.querySelector(".ai-history-back").focus({ preventScroll: true });
}

// Use this, or Retry, as the note and the run are now.
function refreshView() {
  if (!viewing || !historyView) return;
  const use = historyView.querySelector(".ai-history-use");
  const hint = historyView.querySelector(".ai-history-hint");
  let blocked = "";
  if (viewing.retry) {
    blocked = job ? "running" : "";
    hint.textContent = blocked
      ? "A run is going. Retry works once it ends, or after Stop."
      : "Retry runs this prompt again, on the note as it is now.";
  } else {
    blocked = useBlocked({ text: viewing.text, running: !!job, readOnly: markdownInput.readOnly });
    hint.textContent = {
      empty: "This run left no text to use.",
      running: "A run is going. Use this works once it ends, or after Stop.",
      away: "The host is away, so the note cannot change right now."
    }[blocked] || (markdownInput.value.trim()
      ? "Use this puts it in place of what the note has now. Undo brings that back."
      : "Use this puts it into the note.");
  }
  use.disabled = !!blocked;
}

async function showMemoryView(entry) {
  const draw = ++historyDraw;
  let sessionEntries;
  try { sessionEntries = await window.llmMemory.list({ sessionId: entry.sessionId }); }
  catch { sessionEntries = []; }
  if (draw !== historyDraw || !historyDialog.open) return;
  showView({ when: `From History, ${relTime(entry.ts)}`, prompt: entry.content, label: "What it made", text: resultOf(sessionEntries) });
}

function showStoppedView(stoppedJob) {
  showView({
    when: `${stoppedText(stoppedJob)} ${capitalized(relTime(stoppedJob.endedAt || stoppedJob.ts))}`,
    prompt: combinePrompts(stoppedJob.prompts),
    label: "What it wrote before it stopped",
    text: stoppedJob.partial || "",
    retry: stoppedJob
  });
}

historyButton.addEventListener("click", () => {
  ensureHistoryDialog().showModal();
  renderHistory({ loading: true });
});

// Out of History, to the note and the panel as they are, the run too.
function backToCurrent() {
  if (historyDialog?.open) historyDialog.close();
  setPanelOpen(true);
}

// What History shows follows the run: it starts, it ends, it is saved.
function historyChanged() {
  if (!historyDialog?.open) return;
  if (viewing) refreshView();
  else renderHistory();
}

// The In progress card says what the status says.
function historyStatus(current) {
  if (runningMeta && job === current) runningMeta.textContent = current.status;
}

// An item put into the note, in place of what it had, as one change: peers
// get it, and Undo, or Cmd+Z in the note, takes it back.
function useFromHistory(text) {
  if (useBlocked({ text, running: !!job, readOnly: markdownInput.readOnly })) return refreshView();
  const before = markdownInput.value;
  replaceNote(text);
  last = null;
  backToCurrent();
  hideAnswer();
  setStatus("Put in from History.", "done");
  offerUndo(before, markdownInput.value);
}

function retryFromHistory(stoppedJob) {
  if (job) return refreshView();
  backToCurrent();
  retryStopped(stoppedJob);
}

function genSessionId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

async function saveGenToMemory(prompt, output, sessionId = genSessionId()) {
  if (!(await memoryEnabled())) return "";
  const ts = new Date().toISOString();
  try {
    await window.llmMemory.add({ appId: APP_ID, sessionId, role: "user", content: prompt, model: "", ts });
    await window.llmMemory.add({ appId: APP_ID, sessionId, role: "assistant", content: output, model: "", ts });
    return sessionId;
  } catch {
    return "";
  }
}

function capitalized(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function relTime(ts) {
  if (!ts) return "";
  const m = Math.floor((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 1)  return "just now";
  if (m < 60) return m + "m ago";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "h ago";
  return Math.floor(h / 24) + "d ago";
}

// The latest of AI memory as the run's context, and the newest entry's time,
// which the note keeps so later entries can be told apart as new, with what
// the person's other devices remember about what it was asked (ai-memory.js
// askDevices). Null with memory off.
async function buildMemoryContext(prompt = "") {
  if (!(await memoryEnabled())) return null;
  try {
    const [entries, items] = await Promise.all([window.llmMemory.list({ limit: CONTEXT_ENTRIES }), askDevices(window.llmMemory, prompt)]);
    const context = memoryContext(entries);
    return { ...context, text: context.text + devicesContext(items) };
  } catch {
    return { text: "", newest: "" };
  }
}

function appendLog(title, message) {
  const dt = document.createElement("dt");
  dt.textContent = title;
  aiLogs.appendChild(dt);
  const dd = document.createElement("dd");
  dd.textContent = message;
  aiLogs.appendChild(dd);
}

// Set while the status asks for a prompt, which typing one answers.
let promptMissing = false;

function setStatus(text, state = "") {
  promptMissing = false;
  aiStatus.textContent = text;
  aiStatus.dataset.state = state;
}

function showError(message) {
  setStatus(message, "error");
  if (needsSettings(message)) aiStatus.append(" ", settingsLink());
}

function statusButton(label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ai-text-button";
  button.textContent = label;
  button.addEventListener("click", onClick);
  aiStatus.append(" ", button);
}

let lastAnswer = "";

function showAnswer(text, label = "Answer") {
  lastAnswer = text;
  aiAnswerLabel.textContent = label;
  // One text node, its words changed in place: the box keeps its scroll.
  if (aiAnswerText.firstChild?.nodeType === Node.TEXT_NODE && aiAnswerText.childNodes.length === 1) {
    if (aiAnswerText.firstChild.data !== text) aiAnswerText.firstChild.data = text;
  } else {
    aiAnswerText.textContent = text;
  }
  aiAnswer.classList.remove("hidden");
}

function hideAnswer() {
  lastAnswer = "";
  aiAnswerText.textContent = "";
  aiAnswer.classList.add("hidden");
}

// Where Insert puts an answer: at the note's caret once someone has put one
// there, at the end before that.
let noteCaretPlaced = false;
markdownInput.addEventListener("pointerdown", () => { noteCaretPlaced = true; });
markdownInput.addEventListener("keydown", () => { noteCaretPlaced = true; });

// Text into the note as one edit, the way typing goes in: peers get it, and
// Cmd+Z in the note takes it back.
function editNote(start, end, text) {
  // A textarea keeps "\n" alone, so compare like with like.
  text = text.replace(/\r\n?/g, "\n");
  const focused = document.activeElement;
  const value = markdownInput.value;
  const expected = value.slice(0, start) + text + value.slice(end);
  markdownInput.focus({ preventScroll: true });
  let inserted = false;
  // With the Preview view the editor is hidden and takes no focus: typing
  // the text in then would put it wherever the focus is, the prompt too.
  if (document.activeElement === markdownInput) {
    markdownInput.setSelectionRange(start, end);
    try { inserted = document.execCommand("insertText", false, text); } catch { }
  }
  if (!inserted || markdownInput.value !== expected) {
    markdownInput.value = expected;
    markdownInput.setSelectionRange(start + text.length, start + text.length);
    markdownInput.dispatchEvent(new Event("input", { bubbles: true }));
  }
  return focused;
}

// The whole note in place of what it held, with the focus left where it was
// so typing carries on there. From the top, or where the note was scrolled
// to while the words came in.
function replaceNote(text, { scrollTop = 0 } = {}) {
  const focused = editNote(0, markdownInput.value.length, text);
  markdownInput.setSelectionRange(0, 0);
  markdownInput.scrollTop = scrollTop;
  noteCaretPlaced = false;
  if (focused && focused !== document.body && focused !== markdownInput) focused.focus({ preventScroll: true });
  attributeLocalWholeDocument({ reset: true, broadcastPresence: true });
  renderPreview();
  scheduleSend();
  scheduleDraftSave();
}

// Text selected in the note a moment ago is what an edit is about. An old
// selection, left from something else, is not.
const SELECTION_FRESH_MS = 3 * 60_000;
let selectedAt = 0;
function noteSelection() {
  selectedAt = markdownInput.selectionStart !== markdownInput.selectionEnd ? Date.now() : 0;
}
for (const type of ["select", "mouseup", "keyup"]) markdownInput.addEventListener(type, noteSelection);

function freshSelection() {
  const { selectionStart, selectionEnd } = markdownInput;
  if (!selectedAt || Date.now() - selectedAt > SELECTION_FRESH_MS || selectionStart === selectionEnd) return {};
  return { selStart: selectionStart, selEnd: selectionEnd };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// This tab is behind another one (unified-preload.js marks it), or the
// window is away: no frames are drawn, and timers wait a second or more. A
// run goes on there all the same, without anything shown as it goes.
function tabHidden() {
  return document.hidden || document.documentElement.dataset.peerskyTab === "hidden";
}

// A draw at the next frame, or, behind another tab, where frames stop, in
// a moment: a new note still goes into the note there as it is written, for
// the others in its room. Gives back what stops it.
function nextDraw(draw) {
  let timer = 0;
  const id = requestAnimationFrame(() => {
    clearTimeout(timer);
    draw();
  });
  timer = setTimeout(() => {
    cancelAnimationFrame(id);
    draw();
  }, tabHidden() ? 250 : 1000);
  return () => {
    cancelAnimationFrame(id);
    clearTimeout(timer);
  };
}

// The editor scrolled to a place in the note, a third of the way down,
// unless it is in sight already or the person is writing in the note.
function revealInNote(offset) {
  if (document.activeElement === markdownInput) return;
  const top = editorOffsetTop(offset);
  if (top === null) return;
  const from = markdownInput.scrollTop;
  if (top >= from + 24 && top <= from + markdownInput.clientHeight - 72) return;
  markdownInput.scrollTop = Math.max(0, top - markdownInput.clientHeight / 3);
}

// One change into the note as it is now, the way typing goes in: peers get
// that change alone, Cmd+Z takes it back, and the person's own caret, focus
// and place in the note stay as they were. A change above what is in sight
// moves it by as much as the change is high, so what is in sight stays put.
function applyAt(start, end, text) {
  const selStart = markdownInput.selectionStart;
  const selEnd = markdownInput.selectionEnd;
  const top = markdownInput.scrollTop;
  const above = top > 0 && (editorOffsetTop(end) ?? Infinity) < top;
  const height = markdownInput.scrollHeight;
  const focused = editNote(start, end, text);
  const delta = text.length - (end - start);
  const moved = (at) => (at <= start ? at : at >= end ? at + delta : start + text.length);
  markdownInput.setSelectionRange(moved(selStart), moved(selEnd));
  selectedAt = 0;
  markdownInput.scrollTop = Math.max(0, top + (above ? markdownInput.scrollHeight - height : 0));
  if (focused && focused !== document.body && focused !== markdownInput) focused.focus({ preventScroll: true });
}

// The changes of an edit into the note, one at a time, each at its place in
// the note as it is by then, with the AI's caret shown there first. What
// someone else changed meanwhile stays: a change whose place is gone is left
// out and counted. Stop ends it between two changes. The note is brought to
// the first change only, once: brought to each one, it jumped up and down
// the note. A few seconds in all, and none behind another tab, where each
// pause took a second or more.
async function applyEdit(current, hunks) {
  const applied = [];
  let missed = 0;
  let shift = 0;
  let shown = false;
  const pause = Math.max(40, Math.min(360, Math.round(1600 / Math.max(1, hunks.length))));
  const wait = () => (tabHidden() ? null : sleep(pause));
  for (const hunk of hunks) {
    if (current.controller.signal.aborted || current.left || current.cleared) break;
    const place = markdownInput.readOnly ? null : placeHunk(markdownInput.value, hunk, hunk.at + shift);
    if (!place) {
      missed++;
      continue;
    }
    if (!shown && !tabHidden()) revealInNote(place.start);
    shown = true;
    setAiCursor(place.start);
    await wait();
    // Again: the note may have changed in that moment.
    const now = markdownInput.readOnly ? null : placeHunk(markdownInput.value, hunk, place.start);
    if (!now || current.left || current.cleared) {
      missed++;
      continue;
    }
    applyAt(now.start, now.end, hunk.after);
    shift = now.start - hunk.at + hunk.after.length - hunk.before.length;
    applied.push({ start: now.start, before: hunk.before, after: hunk.after, lead: hunk.lead });
    setAiCursor(now.start + hunk.after.length);
    await wait();
  }
  setAiCursor(null);
  return { applied, missed };
}

// An edit taken back: each change swapped for what it replaced, where it
// still is. False, and nothing touched, when the note changed there since.
function undoEdit(record) {
  if (markdownInput.readOnly) {
    setStatus("The host is away, so the note cannot change right now.", "error");
    return false;
  }
  const now = markdownInput.value;
  const { text, missed } = undoHunks(now, record.edit.applied);
  if (missed) {
    setStatus("The note changed there since, so this cannot be taken back.");
    return false;
  }
  let head = 0;
  while (head < now.length && head < text.length && now[head] === text[head]) head++;
  let tail = 0;
  while (tail < now.length - head && tail < text.length - head && now[now.length - 1 - tail] === text[text.length - 1 - tail]) tail++;
  if (now !== text) applyAt(head, now.length - tail, text.slice(head, text.length - tail));
  if (record.titleWas !== undefined) setDocumentTitle(record.titleWas);
  record.applied = false;
  return true;
}

// The Document title the publish bar has, when the person gave the note one:
// a new title asked of Local AI is that one too, or the tab would go on
// showing the old one. Gives back what it was, or undefined when it has none.
function setDocumentTitle(title) {
  if (!titleInput || !titleInput.value.trim()) return undefined;
  const was = titleInput.value;
  titleInput.value = title;
  titleInput.dispatchEvent(new Event("input", { bubbles: true }));
  return was;
}

function offerEditUndo(record) {
  undoLast = () => {
    if (job || !record.applied) return;
    if (undoEdit(record)) setStatus("The edit was taken back.", "done");
  };
  statusButton("Undo", undoLast);
}

function offerUndo(before, after) {
  undoLast = () => {
    if (job) return;
    if (markdownInput.value !== after) {
      setStatus("The note changed since, so there is nothing to undo.");
      return;
    }
    if (markdownInput.readOnly) {
      setStatus("The host is away, so the note cannot change right now.", "error");
      return;
    }
    replaceNote(before);
    if (last) last.applied = false;
    setStatus("The note is back as it was.", "done");
  };
  statusButton("Undo", undoLast);
}

// ---- Done, and in the note ----

// Once what the model wrote is in the note, the panel closes so the note has
// the room, and a notice says what changed, with Undo and Retry while it
// shows: they were what people reached for next. An answer to read, a
// failure or a stop keeps the panel open, and so does a prompt being
// written or waiting its turn.
const doneBox = document.getElementById("ai-done");
const doneText = document.getElementById("ai-done-text");
const doneUndo = document.getElementById("ai-done-undo");
const doneRetry = document.getElementById("ai-done-retry");
const DONE_MS = 8000;
let doneTimer = 0;
// What Undo does for the last run that put something into the note.
let undoLast = null;

function closeAfterWrite(said) {
  if (waiting.length || aiPromptBox.value.trim()) return;
  setPanelOpen(false);
  showDone(said, { undo: !!undoLast, retry: !!last });
}

function showDone(text, { undo = false, retry = false } = {}) {
  if (!doneBox) return;
  clearTimeout(doneTimer);
  doneText.textContent = text;
  doneUndo.classList.toggle("hidden", !undo);
  doneRetry.classList.toggle("hidden", !retry);
  doneBox.classList.remove("hidden");
  doneTimer = setTimeout(hideDone, undo || retry ? DONE_MS : DONE_MS / 2);
}

function hideDone() {
  clearTimeout(doneTimer);
  doneBox?.classList.add("hidden");
}

doneUndo?.addEventListener("click", () => {
  const undo = undoLast;
  undoLast = null;
  undo?.();
  showDone(aiStatus.textContent.replace(/\s*(Undo|Retry)\s*/g, " ").trim());
});
doneRetry?.addEventListener("click", () => {
  hideDone();
  setPanelOpen(true);
  retry();
});
// Typing in the note ends the notice.
markdownInput.addEventListener("keydown", hideDone);

function offerRetry() {
  if (last) statusButton("Retry", retry);
}

copyAiAnswerButton.addEventListener("click", async () => {
  const copied = await copyText(lastAnswer.trim());
  copyAiAnswerButton.textContent = copied ? "Copied" : "Could not copy";
  setTimeout(() => { copyAiAnswerButton.textContent = "Copy"; }, 1500);
});

insertAiAnswerButton.addEventListener("click", () => {
  const text = lastAnswer.trim();
  if (!text) return;
  if (markdownInput.readOnly) {
    setStatus(job ? "Wait for the AI to finish, then insert it." : "The host is away, so the note cannot change right now.", "error");
    return;
  }
  const value = markdownInput.value;
  const start = noteCaretPlaced ? markdownInput.selectionStart : value.length;
  const end = noteCaretPlaced ? markdownInput.selectionEnd : value.length;
  const before = value.slice(0, start);
  const after = value.slice(end);
  // On lines of its own, a blank line from what is around it.
  const lead = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail = !after || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  editNote(start, end, lead + text + trail);
  noteCaretPlaced = true;
  setStatus("Added to the note.", "done");
});

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    let copied = false;
    try { copied = document.execCommand("copy"); } catch { }
    area.remove();
    return copied;
  }
}

// The run going on: { controller, prompts, source, undoTo, model, writing,
// next, cleared, left, status }. writing turns true with the first words of
// the answer; status is what the status line says of it, History too.
let job = null;
// Prompts sent while the model was writing, for the run after this one.
let waiting = [];
// The last run, for Undo and Retry: { prompts, model, source, undoTo, after,
// applied, retryOf }. applied while the note holds what it wrote; retryOf
// is the stopped run in History that Retry takes the place of.
let last = null;

function aiAvailable() {
  return !!(window._llmBridge?.chatStream || window.llm?.chat);
}

function setBusy(busy) {
  generateButton.textContent = busy ? "Stop" : "Generate";
  generateButton.title = busy ? "Stop" : GENERATE_TITLE;
  generateButton.classList.toggle("primary", !busy);
  generateButton.classList.toggle("stop", busy);
  // Seen on the bar too, with the panel closed.
  toggleAiButton.classList.toggle("busy", busy);
  showSendButton();
  // History shows a run as it starts; once it ends, when its record is
  // kept (run).
  if (busy) historyChanged();
}

// Send shows while a run goes on and the box has a prompt in it.
function showSendButton() {
  sendPromptButton.classList.toggle("hidden", !job || !aiPromptBox.value.trim());
}

// The prompt out of the box, as a chat takes it, so the next one can be
// written meanwhile.
function takePrompt() {
  aiPromptBox.value = "";
  try { localStorage.setItem(AI_PROMPT_STORAGE, ""); } catch { }
  showSendButton();
}

// Prompts that did not run, back in the box so none is lost.
function putBack(prompts) {
  const text = [...prompts, aiPromptBox.value.trim()].filter(Boolean).join("\n\n");
  aiPromptBox.value = text;
  try { localStorage.setItem(AI_PROMPT_STORAGE, text); } catch { }
  showSendButton();
}

// Prompts run again from the box they were put back in: out of it now.
function takeBack(prompts) {
  if (aiPromptBox.value.trim() === prompts.join("\n\n").trim()) takePrompt();
}

function waitingText() {
  const n = waiting.length;
  return n ? ` · ${n} more ${n === 1 ? "prompt" : "prompts"} waiting` : "";
}

function sendPrompt() {
  const prompt = aiPromptBox.value.trim();
  if (!prompt) {
    if (job) return;
    hideAnswer();
    setStatus("Write a prompt first.", "error");
    promptMissing = true;
    aiPromptBox.focus();
    return;
  }
  if (!aiAvailable()) {
    setStatus("AI is not available on this page.", "error");
    return;
  }
  takePrompt();
  const action = whenSent({ running: !!job, writing: !!job?.writing });
  if (action === "start") {
    run([prompt]);
  } else if (action === "restart") {
    // Nothing written yet: one answer for all of them.
    job.next = [...(job.next || job.prompts), prompt];
    job.controller.abort();
  } else {
    waiting.push(prompt);
    job.showWorking?.();
  }
}

function stopRun() {
  if (!job) return;
  const notRun = [...(job.next ? job.next.slice(job.prompts.length) : []), ...waiting];
  job.next = null;
  waiting = [];
  job.controller.abort();
  putBack([...job.prompts, ...notRun]);
}

function retry() {
  if (job || !last) return;
  takeBack(last.prompts);
  if (last.edit) {
    // Again on the note as it was before the edit, when it can go back.
    if (last.applied && !undoEdit(last)) return;
    run(last.prompts, { model: last.model });
  } else if (last.applied) {
    if (markdownInput.value !== last.after) {
      setStatus("The note changed since, so Retry would lose that. Send the prompt again to run it on the note as it is.");
      return;
    }
    if (markdownInput.readOnly) {
      setStatus("The host is away, so the note cannot change right now.", "error");
      return;
    }
    // Again from the note it began with, in place of what it wrote.
    run(last.prompts, { source: last.source, undoTo: last.undoTo, model: last.model });
  } else {
    run(last.prompts, { model: last.model, replaces: last.retryOf });
  }
}

// ---- Runs that stopped before their end ----

function modelOf(stoppedJob) {
  return stoppedJob.model === null ? undefined : stoppedJob.model;
}

// The box as a stopped run left it: that note's prompt, which goes out of
// the box again if another note opens before anyone touches it.
let restored = null;

// A stopped run as it was: its prompt back in the box, what it wrote below,
// and Retry, on the note as it is now.
function showStopped(stoppedJob) {
  if (job) return;
  if (!aiPromptBox.value.includes(stoppedJob.prompts.join("\n\n"))) putBack(stoppedJob.prompts);
  restored = { key: noteKey, text: aiPromptBox.value };
  last = { prompts: stoppedJob.prompts, model: modelOf(stoppedJob), source: null, undoTo: null, after: null, applied: false, retryOf: stoppedJob.id };
  if (stoppedJob.partial) showAnswer(stoppedJob.partial, "Not in the note");
  else hideAnswer();
  setStatus(`${stoppedText(stoppedJob)} The note was not changed.`);
  offerRetry();
}

function retryStopped(stoppedJob) {
  if (job) return;
  last = { prompts: stoppedJob.prompts, model: modelOf(stoppedJob), applied: false, retryOf: stoppedJob.id };
  retry();
}

// A run this note had going when the page went (a reload, a crash): stopped,
// and the person picks up where it was. Not when the same note runs one in
// another tab.
async function recoverRun() {
  const store = jobs;
  const key = noteKey;
  if (!store) return;
  const stoppedJob = await recoverFree(store, navigator.locks);
  if (!stoppedJob || noteKey !== key || job) return;
  showStopped(stoppedJob);
  // Open, so what happened to it is in sight.
  if (aiContainer.classList.contains("hidden")) setPanelOpen(true);
}

// What the model is and where it runs, before its first words say.
async function modelLabel(model) {
  const bridge = window._llmBridge;
  if (!bridge?.modelInfo) return picker.nameOf(model);
  try {
    const info = await bridge.modelInfo(model === undefined ? undefined : { model });
    const name = picker.nameOf(model) || (typeof info?.model === "string" ? info.model : "");
    return info?.route ? routeText(info.route, name) : name;
  } catch {
    return picker.nameOf(model);
  }
}

// The preview follows the words as they come, drawn less often on a note
// that takes long to draw.
let renderTimer = 0;
let renderAfter = 0;
function renderSoon() {
  if (renderTimer) return;
  renderTimer = setTimeout(() => {
    renderTimer = 0;
    const started = performance.now();
    renderPreview();
    renderAfter = performance.now() + Math.max(80, (performance.now() - started) * 3);
  }, Math.max(0, renderAfter - performance.now()));
}

function renderNow() {
  if (renderTimer) clearTimeout(renderTimer);
  renderTimer = 0;
  renderPreview();
}

// The answer so far, into the note, the note scrolled with it only while it
// is at the end, so it can be read further up meanwhile.
function writeLive(text) {
  const atEnd = markdownInput.scrollTop + markdownInput.clientHeight >= markdownInput.scrollHeight - 24;
  const top = markdownInput.scrollTop;
  if (!showAiText(text)) return false;
  markdownInput.scrollTop = atEnd ? markdownInput.scrollHeight : top;
  renderSoon();
  return true;
}

// The words so far go into the note's record of the run as they come, for a
// reload in the middle: once more as the page goes. A reload stops the
// answer before the page is gone, which the run would take for a failure:
// it waits a moment instead, and when the page is still here after all, it
// ends as it would have.
let pageGoing = false;
function goingAway() {
  pageGoing = true;
  jobs?.flush();
}
window.addEventListener("beforeunload", goingAway);
window.addEventListener("pagehide", goingAway);
window.addEventListener("pageshow", () => { pageGoing = false; });

function untilPageStays() {
  if (!pageGoing) return null;
  return new Promise((resolve) => setTimeout(() => {
    pageGoing = false;
    resolve();
  }, 2000));
}

async function run(prompts, { source, undoTo, model, replaces = "", news = null } = {}) {
  const base = markdownInput.value;
  source = source ?? base;
  undoTo = undoTo ?? base;
  const prompt = combinePrompts(prompts);
  const asks = prompts.join("\n");
  // A template just as it was put in is written anew, in its own kind.
  const fresh = isUntouchedTemplate(source) && !prompts.every(isQuestion);
  const mode = modeFor(prompts, fresh ? "" : source);
  // The note turns into slides or a paper only when one was asked for, or it
  // is one already.
  const format = formatFor(asks, source, mode);
  const slides = format === "slides";
  // An edit is kept to the part of the note it is about (ai-edit.js). Slides
  // or a paper asked of a note that is not one yet make all of it one, from
  // the note as it is.
  const scope = mode === "edit" ? editScope(source, asks, { ...freshSelection(), wholeNote: makesOver(asks, source, mode) }) : null;
  const makeOver = scope?.kind === "note" && makesOver(asks, source, mode);
  const part = scope ? source.slice(scope.start, scope.end) : "";
  const controller = new AbortController();
  const store = jobs;
  const jobId = newJobId();
  const current = { controller, prompts, source, undoTo, model: undefined, writing: false, next: null, cleared: false, left: false, status: "" };
  job = current;
  last = null;
  undoLast = null;
  hideDone();
  hideAnswer();
  hideSuggestion();
  setBusy(true);
  aiLogs.textContent = "";
  appendLog("Prompt", prompt);
  if (mode !== "new") appendLog(scope && scope.kind !== "note" ? "Part" : "Draft", scope ? part : source);
  appendLog("Mode", scope ? `Edit ${scope.label}` : MODE_LABELS[mode]);

  // Kept as it goes, under this note, so a reload stops it where it was.
  store?.start({ id: jobId, prompts, model: null, step: 0, steps: 1, label: "Starting", partial: "" }, { replaces });
  let release = () => {};
  if (store) holdJob(navigator.locks, store.key, new Promise((resolve) => { release = resolve; }));

  let verb = "Starting";
  let where = "";
  let routed = false;
  // The model the route names, for where the answer went on.
  let answeredBy = "";
  // Set while the answer waits for another to finish.
  let wait = "";
  // The memory the answer holds on the device that runs it.
  let inUse = "";
  // How far an edit has come ("40%").
  let written = "";
  current.showWorking = () => {
    if (job !== current) return;
    const notice = current.notice && !current.writing ? current.notice + " " : "";
    current.status = `${notice}${wait || verb}…${!wait && written ? " " + written : ""}${where ? " · " + where : ""}${inUse ? " · " + inUse : ""}${waitingText()}`;
    setStatus(current.status, "busy");
    historyStatus(current);
  };
  current.showWorking();

  // Only a new note streams into the note. An edit goes in change by change
  // once it is written, and the rest of the note is never touched.
  const live = mode === "new";
  let inNote = live;
  let content = "";
  // Stops the draw to come, while one is to come.
  let cancelDraw = null;
  let scrollTop = 0;
  let shownPart = false;
  // Drawn at most once a frame.
  const draw = () => {
    cancelDraw = null;
    let text = stripThink(content);
    // What the model says to the person never goes into the note.
    if (mode === "new") text = withoutChatter(text, { final: false });
    if (!slides) text = withoutSlideMarks(text);
    if (!text.trim()) return;
    store?.update(jobId, { partial: text });
    if (mode === "question") {
      showAnswer(text);
    } else if (mode === "edit") {
      // Nothing into the note yet: the status says how far it has come, and
      // the AI's caret waits at the part it is writing again, brought into
      // sight once.
      const now = editProgress(text, part);
      if (now !== written) {
        written = now;
        current.showWorking();
      }
      const at = markdownInput.readOnly ? null : placeHunk(markdownInput.value, { before: part.slice(0, 80), lead: "" }, scope.start)?.start ?? null;
      if (at !== null && !shownPart) {
        shownPart = true;
        if (scope.kind !== "note") revealInNote(at);
      }
      setAiCursor(at);
    } else if (inNote && writeLive(text)) {
      scrollTop = markdownInput.scrollTop;
    } else {
      // The note changed meanwhile: the rest comes in below instead.
      inNote = false;
      showAnswer(text, "Not in the note");
    }
  };

  let output = "";
  let failure = null;
  let memory = null;
  // The note as a question about it took it: cut when it is a long one.
  let fitted = null;
  // A runaway loop in the answer, which stops it at once.
  let loop = null;
  let checkedAt = 0;
  const startedAt = new Date().toISOString();
  try {
    if (scope?.title) {
      // A title given word for word goes in as it is, with no model.
      content = titleLine(scope, part);
    } else {
      await picker.ready();
      current.model = model !== undefined ? picker.check(model) : picker.model();
      store?.update(jobId, { model: current.model ?? null });
      modelLabel(current.model).then((text) => {
        if (!routed && text) {
          where = text;
          current.showWorking();
        }
      });
      if (live && !controller.signal.aborted) startAiWriting();
      // An edit goes without the recent chats: it is about the words in the
      // note, and a small model wrote the chats into the note instead. News
      // picked for an update of the note still goes along.
      const partOnly = !!scope && scope.kind !== "note";
      memory = scope && !news ? null : await buildMemoryContext(prompt);
      const memText = (scope ? "" : memory?.text || "") + (news ? newsContext(news) : "");
      // A question about a note longer than the model reads at once goes
      // with the parts of the note that bear on it (ai-text.js).
      if (mode === "question") {
        let contextTokens;
        try { contextTokens = (await window._llmBridge?.modelInfo?.(current.model === undefined ? undefined : { model: current.model }))?.contextTokens; } catch {}
        fitted = noteForQuestion(prompt, source, noteRoom(contextTokens, { used: memText.length }));
      }
      const messages = scope && scope.kind !== "note"
        ? editMessages(prompt, part, memText, { heading: scope.kind === "heading", titleOf: scope.kind === "title" ? source : "", slides: slides ? EDIT_SLIDES : "" })
        : buildMessages(mode, prompt, fitted ? fitted.text : source, memText, { format, parts: fitted?.cut === true, makeOver });
      if (!controller.signal.aborted) {
        const args = { messages, temperature: 0.6, maxTokens: partOnly ? editTokens(part) : fitted?.cut ? NOTE_ANSWER_TOKENS : 4096 };
        if (mode === "edit") args.presencePenalty = EDIT_PRESENCE_PENALTY;
        if (current.model !== undefined) args.model = current.model;
        // The reasoning only says the model is at work: the note never gets it.
        await streamChat(args, controller.signal, (value) => {
          const waitNow = waitStatus(value);
          if (waitNow !== null) {
            wait = waitNow;
            current.showWorking();
            return;
          }
          if (wait) {
            wait = "";
            current.showWorking();
          }
          // The first piece says where the answer runs (PeerSky's own pages).
          if (value?.route && !routed) {
            routed = true;
            where = routeText(value.route, picker.nameOf(current.model));
            answeredBy = routeModel(value.route, picker.nameOf(current.model));
            inUse = memoryInUse(value.route);
            current.showWorking();
          }
          // The device running it stopped and another went on from where it
          // was: the note goes on as it was, and the status names that one.
          if (value?.recovered && typeof value.recovered === "object") {
            where = movedText(value.recovered, answeredBy);
            inUse = "";
            current.showWorking();
          }
          const { text, reasoning } = deltaParts(value);
          if (!text && !reasoning) return;
          content += text;
          if (!loop && content.length - checkedAt >= LOOP_CHECK_CHARS) {
            checkedAt = content.length;
            loop = findLoop(stripThink(content));
            if (loop) {
              controller.abort();
              return;
            }
          }
          if (!current.writing && stripThink(content).trim()) {
            current.writing = true;
            verb = mode === "question" ? "Answering" : mode === "edit" ? `Editing ${scope.label}` : "Writing";
            store?.update(jobId, { label: verb });
            current.showWorking();
          } else if (reasoning && !current.writing && verb !== "Thinking") {
            verb = "Thinking";
            current.showWorking();
          }
          if (!cancelDraw) cancelDraw = nextDraw(draw);
        }, { bridge: window._llmBridge, llm: window.llm });
      }
    }
    cancelDraw?.();
    if (!controller.signal.aborted) draw();
  } catch (error) {
    failure = error;
  } finally {
    cancelDraw?.();
    cancelDraw = null;
  }
  // Kept as going while the page reloads: the next one takes it back.
  await untilPageStays();
  release();

  // A loop is cut back to its first copy.
  output = loop ? loop.kept : stripThink(content).trim();
  if (mode === "new") output = withoutChatter(output).trim();
  // A heading or a title is one line, never slides or a paper.
  const oneLine = scope?.kind === "heading" || scope?.kind === "title";
  if (!slides) output = withoutSlideMarks(output).trim();
  else if (mode !== "question" && !oneLine) {
    // Slides as the slides view and Export slides split them, whatever
    // shape the model wrote them in (ai-text.js). A deck asked for whole is
    // made whole; part of a deck, or a deck edited for something else,
    // keeps its slides as they are.
    const whole = !scope || (scope.kind === "note" && wantsSlides(asks));
    output = toSlides(scope ? withoutChatter(output, { original: part }) : output, { original: part, whole }).trim();
  }
  if (format === "paper" && mode !== "question" && !oneLine) {
    // A paper as the preview lays it out (ai-text.js): made whole when it
    // was asked for whole, else with its mark kept on top.
    output = toPaper(scope ? withoutChatter(output, { original: part }) : output, { whole: !scope || makeOver, original: part, prompt }).trim();
  }
  const held = live ? endAiWriting() : { kept: true };
  if (live) renderNow();

  // An edit that came whole: its changes go into the note now, one by one,
  // while Stop still shows.
  let edit = null;
  if (mode === "edit" && output && !loop && !failure && !controller.signal.aborted && !current.left && !current.cleared) {
    // A note made over is all new: an answer shorter than the note is not one
    // that ran out of room.
    const plan = planEdit(part, output, { note: source, kind: scope.kind, keepTail: !makeOver && !asksForLess(prompt), addOnly: asksToAddOnly(prompt), atStart: addsAtStart(prompt) });
    edit = { plan, applied: [], missed: 0, away: markdownInput.readOnly };
    if (!plan.reject && !edit.away) {
      verb = `Putting the changes in ${scope.label}`;
      written = "";
      current.showWorking();
      Object.assign(edit, await applyEdit(current, hunksFor(source, scope, plan.hunks)));
    }
  }
  setAiCursor(null);

  const next = current.next;
  const record = { prompts, model: current.model, source, undoTo, after: null, applied: false };
  job = null;
  setBusy(false);

  if (current.left) {
    // Its note was left: it stops there, and nothing of it shows in this
    // one. Opening that note again picks it up, prompt and all.
    store?.update(jobId, { reason: "left", prompts: current.left, partial: output });
    store?.flush();
    return;
  }

  if (next || current.cleared) {
    store?.end(jobId, "replaced");
    if (next) run(next, { source, undoTo });
    else historyChanged();
    return;
  }

  if (edit && edit.applied.length) {
    // In the note already, whatever ended the run after: Undo takes it back.
    store?.end(jobId, "done");
    appendLog("Result", output);
    record.edit = { applied: edit.applied };
    record.applied = true;
    last = record;
    const total = edit.plan.hunks.length;
    const stopped = controller.signal.aborted && edit.applied.length + edit.missed < total;
    const summary = editSummary(appliedWords(edit.applied), scope.label, edit.applied.length);
    let said = stopped ? `Stopped. ${summary}` : `Done. ${summary}`;
    if (scope.label === "the title" && !stopped) {
      // Said by its new words, and the Document title follows.
      const title = edit.plan.text.replace(/^\s*#{1,6}\s*/, "");
      record.titleWas = setDocumentTitle(title);
      said = `Done. The title is now “${title}”.`;
    }
    if (edit.missed) said += ` ${edit.missed} more could not be placed: the note changed there meanwhile.`;
    if (edit.plan.cut) said += " The answer stopped short, so the end of that part stays as it was.";
    setStatus(said, "done");
    offerEditUndo(record);
    offerRetry();
    if (!stopped) closeAfterWrite(said);
    const sessionId = genSessionId();
    const saved = await saveGenToMemory(prompt, markdownInput.value, sessionId);
    if (memory && store === jobs) {
      const key = memoryKey(APP_ID, noteKey);
      const usedUpTo = [memory.newest, news?.newest].filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0] || startedAt;
      writeRecord(storage, key, memoryRecord(readRecord(storage, key), { prompt: news ? "" : prompt, result: markdownInput.value, usedUpTo, sessionId: saved }));
    }
  } else if (edit) {
    store?.end(jobId, "done");
    appendLog("Result", output);
    last = record;
    if (edit.plan.reject === "strayed") {
      showAnswer(output, "Not in the note");
      setStatus(`The model wrote more than ${scope.label}, so nothing went into the note. The text is below.`, "error");
    } else if (edit.away) {
      showAnswer(edit.plan.text, "Not in the note");
      setStatus("The host is away, so the note was not changed. The text is below.", "error");
    } else if (edit.missed) {
      showAnswer(edit.plan.text, "Not in the note");
      setStatus("The note changed there while this was written, so it was not put in. The text is below.", "error");
    } else if (controller.signal.aborted) {
      showAnswer(edit.plan.text, "Not in the note");
      setStatus("Stopped. The note was not changed.");
    } else if (scope.title) {
      setStatus(`The title is already “${scope.title}”.`);
    } else {
      setStatus(scope.kind === "note"
        ? "The model changed nothing in the note. Say which part to change, or select the text first, and try again."
        : `The model changed nothing in ${scope.label}. Try again, or say it another way.`);
    }
    offerRetry();
  } else if (loop) {
    store?.end(jobId, "loop", { partial: output });
    appendLog("Stopped", `The model kept repeating itself:\n${loop.unit}`);
    last = record;
    if (output) showAnswer(output, mode === "question" ? "Answer" : "Not in the note");
    setStatus(mode === "question" ? LOOP_STOPPED : `${LOOP_STOPPED} The note was not changed.`, "error");
    offerRetry();
  } else if (controller.signal.aborted) {
    store?.end(jobId, "stop", { partial: output });
    appendLog("Stopped", output || "Nothing came back before Stop.");
    last = record;
    if (output) showAnswer(output, mode === "question" ? "Answer" : "Not in the note");
    setStatus(mode === "question" ? "Stopped." : "Stopped. The note was not changed.");
    offerRetry();
  } else if (failure) {
    const message = errorText(failure);
    store?.end(jobId, "error", { partial: output, error: message });
    appendLog("Error", message);
    last = record;
    if (output) showAnswer(output, mode === "question" ? "Answer" : "Not in the note");
    showError(failedText(message, mode));
    offerRetry();
  } else if (!output) {
    store?.end(jobId, "error", { error: "No content generated." });
    appendLog("Result", "No content generated.");
    last = record;
    setStatus("The model sent back nothing. Try again, or pick another model.", "error");
    offerRetry();
  } else {
    store?.end(jobId, "done");
    appendLog("Result", output);
    last = record;
    // What it said, once what it wrote is in the note.
    let wrote = "";
    if (mode === "question") {
      showAnswer(output);
      setStatus(fitted?.cut ? "Done. This note is longer than the model reads at once, so it read the parts that match your question. The note was not changed." : "Done. The note was not changed.", "done");
    } else if (!held.kept || markdownInput.value !== base) {
      // Someone wrote in the note meanwhile: replacing it would lose that.
      showAnswer(output, "Not in the note");
      setStatus("The note changed while this was written, so it was not replaced. The text is below.", "error");
    } else if (markdownInput.readOnly) {
      // The host left while this was written: keep the text for later.
      showAnswer(output, "Not in the note");
      setStatus("The host is away, so the note was not changed. The text is below.", "error");
    } else {
      replaceNote(output, { scrollTop });
      record.after = markdownInput.value;
      record.applied = true;
      const words = countWords(output);
      wrote = mode === "edit" ? "Done. Edited the note." : `Done. Wrote ${words} ${words === 1 ? "word" : "words"}.`;
      setStatus(wrote, "done");
      offerUndo(undoTo, record.after);
    }
    offerRetry();
    if (wrote) closeAfterWrite(wrote);
    const sessionId = genSessionId();
    const saved = await saveGenToMemory(prompt, output, sessionId);
    // Made with AI memory as context: the note keeps what memory it had, to
    // tell later what is new about it.
    if (record.applied && memory && store === jobs) {
      const key = memoryKey(APP_ID, noteKey);
      const usedUpTo = [memory.newest, news?.newest].filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0] || startedAt;
      // An update keeps the words the note was asked for; its own prompt only
      // says to update.
      writeRecord(storage, key, memoryRecord(readRecord(storage, key), { prompt: news ? "" : prompt, result: output, usedUpTo, sessionId: saved }));
    }
  }

  // A note this made into slides or a paper shows it (layout.js), and a
  // paper's pages take LaTeX mode, which its template turns on (toolbar.js).
  if (record.applied && hasSlideMarks(markdownInput.value) && (fresh || !hasSlideMarks(source))) document.dispatchEvent(new CustomEvent("p2pmd:became-slides"));
  else if (record.applied && hasPaperMark(markdownInput.value) && (fresh || !hasPaperMark(source))) document.dispatchEvent(new CustomEvent("p2pmd:became-paper"));
  // Saved to AI memory by now: History lists it as any other.
  historyChanged();
  // What was sent while it wrote runs now, on the note as it is.
  if (!job && waiting.length) run(waiting.splice(0));
}

generateButton.addEventListener("click", () => {
  if (job) stopRun();
  else sendPrompt();
});

sendPromptButton.addEventListener("click", sendPrompt);

aiPromptBox.addEventListener("keydown", (event) => {
  if (!sendsPrompt(event)) return;
  event.preventDefault();
  sendPrompt();
});

// Clear empties the note (p2p.js) and the prompt with it, and ends a run.
// While the host is away the note stays, and so does the prompt.
clearDraftButton?.addEventListener("click", () => {
  if (markdownInput.value !== "") return;
  waiting = [];
  if (job) {
    job.cleared = true;
    job.next = null;
    job.controller.abort();
  }
  last = null;
  takePrompt();
  hideAnswer();
  setStatus("");
  // An empty note has nothing for AI memory to update.
  if (noteKey) writeRecord(storage, memoryKey(APP_ID, noteKey), null);
  hideSuggestion();
});

// ---- News in AI memory about the note ----

const suggestBox = document.getElementById("ai-suggest");
const suggestText = document.getElementById("ai-suggest-text");
const suggestUpdate = document.getElementById("ai-suggest-update");
const suggestDismiss = document.getElementById("ai-suggest-dismiss");
let news = null;
let newsCheckedAt = 0;

function hideSuggestion() {
  news = null;
  suggestBox?.classList.add("hidden");
}

function showSuggestion(found) {
  news = found;
  if (!suggestBox) return;
  suggestText.textContent = `Your AI memory has something new about ${found.topic}. Update this note?`;
  suggestBox.classList.remove("hidden");
}

// Whether entries newer than the ones the note was made with are about it
// (ai-memory.js). Looked at as the note opens, as the panel does, and as
// the person comes back to the tab: never with memory off, never during a
// run, and it changes nothing by itself.
async function checkMemoryNews({ force = false } = {}) {
  const key = noteKey;
  if (!key || job) return;
  if (!force && Date.now() - newsCheckedAt < NEWS_EVERY_MS) return;
  newsCheckedAt = Date.now();
  const record = readRecord(storage, memoryKey(APP_ID, key));
  if (!record || !(await memoryEnabled())) return hideSuggestion();
  let entries;
  try { entries = await window.llmMemory.list({ limit: 500 }); }
  catch { return; }
  if (key !== noteKey || job) return;
  const found = memoryNews(record, entries, { appId: APP_ID });
  if (found) showSuggestion(found);
  else hideSuggestion();
}

suggestUpdate?.addEventListener("click", () => {
  if (job || !news) return;
  if (!aiAvailable()) {
    setStatus("AI is not available on this page.", "error");
    return;
  }
  if (markdownInput.readOnly) {
    setStatus("The host is away, so the note cannot change right now.", "error");
    return;
  }
  const found = news;
  run([`Update this note with what is new in my AI memory about ${found.topic}. Keep the rest of the note as it is.`], { news: found });
});

suggestDismiss?.addEventListener("click", () => {
  if (!news || !noteKey) return hideSuggestion();
  const key = memoryKey(APP_ID, noteKey);
  const record = readRecord(storage, key);
  if (record) writeRecord(storage, key, { ...record, dismissedUpTo: news.newest });
  hideSuggestion();
});

window.addEventListener("focus", () => checkMemoryNews());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") checkMemoryNews();
});

// ---- Opening and leaving a note ----

// Everything the panel holds belongs to one note. Another note starts clean,
// and a run still going in the one left stops there, kept with that note:
// its prompts go back in the box when it opens again, not in this one.
function enterNote(key) {
  if (key === noteKey && jobs) return;
  hideDone();
  undoLast = null;
  if (job) {
    job.left = [...job.prompts, ...(job.next ? job.next.slice(job.prompts.length) : []), ...waiting];
    job.next = null;
    job.controller.abort();
  }
  // History belongs to the note left.
  if (historyDialog?.open) historyDialog.close();
  waiting = [];
  if (restored && restored.key !== key && aiPromptBox.value === restored.text) takePrompt();
  restored = null;
  noteKey = key;
  jobs = key ? createJobStore(storage, jobsKey(APP_ID, key)) : null;
  last = null;
  hideAnswer();
  hideSuggestion();
  setStatus("");
  if (!key) return;
  recoverRun();
  checkMemoryNews({ force: true });
}

document.addEventListener("p2pmd:note", (event) => enterNote(event.detail?.key || ""));
if (currentNoteKey()) enterNote(currentNoteKey());
