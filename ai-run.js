// How Local AI reads a model's answer, and what a prompt sent while one
// runs does. P2PMD and PeerPad have the same file, so keep the two alike.

// How long a run waits for the next piece of an answer before it gives up:
// longer for the first one, while a model loads or reads a long prompt. Each
// piece that comes starts the wait again, so a slow model that is still
// writing is never cut off.
export const FIRST_PIECE_MS = 5 * 60_000;
export const NEXT_PIECE_MS = 2 * 60_000;

function minutes(ms) {
  const m = Math.round(ms / 60_000);
  if (m >= 1) return m === 1 ? "a minute" : `${m} minutes`;
  const s = Math.max(1, Math.round(ms / 1000));
  return s === 1 ? "a second" : `${s} seconds`;
}

// A model that went quiet: no new words for the whole wait.
export class StalledError extends Error {
  constructor(ms) {
    super(`The model sent nothing for ${minutes(ms)}, so this stopped.`);
    this.name = "StalledError";
    this.code = "ERR_STALLED";
  }
}

// What the promise gives, or null as soon as Stop is pressed.
export function untilStop(promise, signal) {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve(null);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

// What the promise gives, or a StalledError once ms go by without it.
function inTime(promise, ms) {
  promise.catch(() => {});
  if (!(ms > 0) || ms === Infinity) return promise;
  let timer = null;
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new StalledError(ms)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

// One answer, piece by piece, each one handed to onDelta. PeerSky's own
// bridge lets Stop end it at once, even while a model is still loading;
// window.llm alone ends it at the next piece.
export async function streamChat(args, signal, onDelta, { bridge = null, llm = null, firstMs = FIRST_PIECE_MS, nextMs = NEXT_PIECE_MS } = {}) {
  let pieces = 0;
  const wait = () => (pieces ? nextMs : firstMs);

  if (bridge?.chatStream && bridge.iteratorNext && bridge.iteratorReturn) {
    let closed = false;
    let over = false;
    const close = (id) => {
      if (closed) return;
      closed = true;
      try { Promise.resolve(bridge.iteratorReturn(id)).catch(() => {}); } catch { }
    };
    const opening = Promise.resolve(bridge.chatStream(args));
    // Stopped, or given up on, before PeerSky handed the stream over: close
    // it when it does.
    opening.then((id) => { if (over || signal.aborted) close(id); }, () => {});
    let id = null;
    try {
      id = await untilStop(inTime(opening, firstMs), signal);
      if (id == null) return;
      const onAbort = () => close(id);
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        while (!signal.aborted) {
          const step = await untilStop(inTime(Promise.resolve(bridge.iteratorNext(id)), wait()), signal);
          if (!step || step.done) break;
          pieces++;
          onDelta(step.value);
        }
      } finally {
        signal.removeEventListener("abort", onAbort);
      }
    } finally {
      over = true;
      if (id != null) close(id);
    }
    return;
  }

  if (!llm?.chat) throw new Error("AI is not available on this page.");
  const reply = llm.chat(args);
  if (typeof reply?.[Symbol.asyncIterator] === "function") {
    const iterator = reply[Symbol.asyncIterator]();
    try {
      while (!signal.aborted) {
        const step = await untilStop(inTime(Promise.resolve(iterator.next()), wait()), signal);
        if (!step || step.done) break;
        pieces++;
        onDelta(step.value);
      }
    } finally {
      Promise.resolve(iterator.return?.()).catch(() => {});
    }
    return;
  }
  const result = await untilStop(inTime(Promise.resolve(reply), firstMs), signal);
  if (result) onDelta(result);
}

// What a prompt sent now does: it starts a run when none is going; while the
// model has not begun to write, the run starts again with this prompt added,
// so one answer covers them all; once it writes, the prompt waits for it.
export function whenSent({ running = false, writing = false } = {}) {
  if (!running) return "start";
  return writing ? "queue" : "restart";
}

// Whether a key in the prompt box sends the prompt: Enter does, as in
// AI Chat, and so does Ctrl/Cmd+Enter. Shift+Enter makes a new line, and
// an Enter that picks a word for an input method is its own.
export function sendsPrompt(event) {
  return event?.key === "Enter" && !event.shiftKey && !event.isComposing;
}

// Several prompts as one.
export function combinePrompts(prompts) {
  const list = [].concat(prompts).map((p) => String(p ?? "").trim()).filter(Boolean);
  if (list.length <= 1) return list[0] || "";
  return "Do all of these in one answer:\n\n" + list.map((p, i) => `${i + 1}. ${p}`).join("\n\n");
}

// While an answer waits for another to finish first, PeerSky's own pages get
// pieces that say so, { waiting: { reason, ahead } }, and { waiting: false }
// once it may start. What the status says meanwhile: "" when it waits no
// more, null for any other piece.
export function waitStatus(value) {
  if (!value || typeof value !== "object" || !Object.prototype.hasOwnProperty.call(value, "waiting")) return null;
  const wait = value.waiting;
  if (!wait || typeof wait !== "object") return "";
  // The person's devices it waits on, by name, with why each waits, as
  // AI Chat says it (route.js waitText).
  const names = (Array.isArray(wait.devices) ? wait.devices : []).map((d) => String(d?.name || "").replace(/\s+/g, " ").trim().slice(0, 30)).filter(Boolean);
  const who = names.length <= 2 ? names.join(" and ") : `${names[0]} and ${names.length - 1} more`;
  // The device writing it has gone quiet, and the AI mesh is still trying.
  if (wait.reason === "silent") return who ? `${who} ${names.length === 1 ? "is" : "are"} not answering. Still trying.` : "A device is not answering. Still trying.";
  // The model loading on this computer, the first run after a while.
  if (!names.length && !Array.isArray(wait.devices) && wait.why === "loading") return "Loading the model";
  if (who && wait.why === "memory") return `Waiting for ${who} to free up memory`;
  if (who && wait.why === "loading") return `Loading the model on ${who}`;
  if (who && wait.why === "slots") return `Waiting for ${who} to finish other requests`;
  if (wait.reason === "busy") return who ? `Waiting for ${who} to be free` : "Waiting: your devices are busy";
  const ahead = Number.isInteger(wait.ahead) && wait.ahead > 0 ? wait.ahead : 0;
  return ahead ? `Waiting for another answer to finish (${ahead} ahead)` : "Waiting for another answer to finish";
}
