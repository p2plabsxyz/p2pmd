// What Local AI keeps of a run while it goes, so a reload in the middle
// of one loses nothing: the prompt, the model, the steps done and the words
// so far. P2PMD and PeerPad have the same file, so keep the two alike.
//
// It lives in the page's own storage, one entry for each note or page, so a
// run in one note never shows in another. A run that was still going when
// the page loaded again stopped with it: History shows it as stopped, with
// Retry, and it is never saved to AI memory as if it had finished.

export const JOBS_VERSION = 1;
// Stopped runs History keeps for each note, newest first.
export const MAX_STOPPED = 10;
// And for this long.
export const STOPPED_DAYS = 30;
const MAX_PROMPTS = 20;
const MAX_PROMPT_CHARS = 20_000;
const MAX_TEXT_CHARS = 200_000;
const MAX_LABEL_CHARS = 200;

// Why a run stopped before its end.
export const REASONS = ["reload", "stop", "error", "left", "loop"];

// The storage key for a note or page. Not under "p2pmd-room-": P2PMD reads
// every key there as a note.
export function jobsKey(appId, doc = "") {
  const app = String(appId || "app").replace(/[^a-z0-9-]/gi, "").slice(0, 32) || "app";
  return doc ? `${app}-ai-jobs:${String(doc).slice(0, 300)}` : `${app}-ai-jobs`;
}

function text(value, max) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function count(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

// A run as kept: only what Retry and History need, each part cut to size.
// The model is a string: a model's id, "" for Automatic, or null when the run
// left it to Settings.
export function cleanJob(job) {
  if (!job || typeof job !== "object") return null;
  const prompts = (Array.isArray(job.prompts) ? job.prompts : [])
    .map((p) => text(p, MAX_PROMPT_CHARS).trim())
    .filter(Boolean)
    .slice(0, MAX_PROMPTS);
  if (!prompts.length) return null;
  const id = text(job.id, 64);
  if (!id) return null;
  const steps = Math.max(1, count(job.steps, 1));
  const done = {};
  if (job.done && typeof job.done === "object") {
    for (const [key, value] of Object.entries(job.done).slice(0, 10)) {
      if (!/^[a-z]{1,16}$/i.test(key)) continue;
      if (typeof value === "string") done[key] = value.slice(0, MAX_TEXT_CHARS);
      else if (value && typeof value === "object" && typeof value.name === "string") done[key] = { name: value.name.slice(0, 120) };
    }
  }
  const out = {
    id,
    prompts,
    model: typeof job.model === "string" ? job.model.slice(0, 300) : null,
    ts: count(job.ts, 0),
    step: Math.min(count(job.step, 0), steps - 1),
    steps,
    label: text(job.label, MAX_LABEL_CHARS),
    done,
    partial: text(job.partial, MAX_TEXT_CHARS)
  };
  if (REASONS.includes(job.reason)) out.reason = job.reason;
  if (job.error) out.error = text(job.error, 500);
  if (job.endedAt) out.endedAt = count(job.endedAt, 0);
  return out;
}

function empty() {
  return { running: null, stopped: [] };
}

export function readJobs(storage, key) {
  let raw = null;
  try { raw = storage?.getItem(key); } catch { return empty(); }
  if (!raw) return empty();
  let data;
  try { data = JSON.parse(raw); } catch { return empty(); }
  if (!data || typeof data !== "object" || data.v !== JOBS_VERSION) return empty();
  const seen = new Set();
  const stopped = (Array.isArray(data.stopped) ? data.stopped : [])
    .map(cleanJob)
    .filter((job) => job && job.reason && !seen.has(job.id) && seen.add(job.id))
    .slice(0, MAX_STOPPED);
  return { running: cleanJob(data.running), stopped };
}

// False when the storage would not take it (full, or not there).
export function writeJobs(storage, key, jobs) {
  const running = cleanJob(jobs?.running);
  const stopped = (jobs?.stopped || []).map(cleanJob).filter((job) => job && job.reason).slice(0, MAX_STOPPED);
  try {
    if (!running && !stopped.length) storage?.removeItem(key);
    else storage?.setItem(key, JSON.stringify({ v: JOBS_VERSION, running, stopped }));
    return !!storage;
  } catch {
    // Most likely full: the words so far go, the run itself stays.
    try {
      storage?.setItem(key, JSON.stringify({
        v: JOBS_VERSION,
        running: running && { ...running, partial: "", done: {} },
        stopped: stopped.map((job) => ({ ...job, partial: "" }))
      }));
    } catch { }
    return false;
  }
}

// Every key of a storage that starts with `prefix` or is it. A storage that
// cannot list its keys gives none.
export function keysUnder(storage, prefix) {
  const out = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (typeof key === "string" && (key === prefix || key.startsWith(prefix + ":"))) out.push(key);
    }
  } catch { }
  return out;
}

// Clear memory in Settings > AI / LLMs clears what Local AI kept here too:
// the stopped runs of every note or page, with their prompts and the words
// so far. PeerSky says when memory was last cleared (window.llmMemory
// .clearedAt), and every stopped run that began before then goes, whenever
// it stopped: its prompt is from before the clear. The run going now is
// left to end. Gives how many went.
export function dropStoppedBefore(storage, appId, at) {
  if (!storage || !Number.isFinite(at) || at <= 0) return 0;
  let dropped = 0;
  for (const key of keysUnder(storage, jobsKey(appId))) {
    const jobs = readJobs(storage, key);
    const kept = jobs.stopped.filter((job) => (job.ts || job.endedAt) > at);
    if (kept.length === jobs.stopped.length) continue;
    dropped += jobs.stopped.length - kept.length;
    writeJobs(storage, key, { running: jobs.running, stopped: kept });
  }
  return dropped;
}

// The same prompts, put as one string, so a run that finished can drop a
// stopped one it ran again.
function samePrompts(a, b) {
  return a.prompts.join("\n\n") === b.prompts.join("\n\n");
}

// One note's runs: the one going, if any, and the ones that stopped. Every
// change is written at once, except the words so far, which go at most once
// in `every` ms (and at once with flush(), as the page goes).
export function createJobStore(storage, key, { now = () => Date.now(), every = 1000 } = {}) {
  let timer = null;
  let pending = null;

  function load() {
    return readJobs(storage, key);
  }

  function save(jobs) {
    pending = null;
    if (timer) clearTimeout(timer);
    timer = null;
    return writeJobs(storage, key, jobs);
  }

  function flush() {
    if (!pending) return;
    const jobs = load();
    if (jobs.running?.id === pending.id) {
      jobs.running = { ...jobs.running, ...pending.patch };
      save(jobs);
    } else {
      pending = null;
    }
  }

  // A stopped run older than STOPPED_DAYS goes.
  function fresh(jobs) {
    const after = now() - STOPPED_DAYS * 86_400_000;
    jobs.stopped = jobs.stopped.filter((job) => (job.endedAt || job.ts) >= after);
    return jobs;
  }

  return {
    key,
    list() {
      flush();
      return fresh(load());
    },
    // A run begins. One retried from History takes its place there. Only one
    // goes at a time, and a page takes back what it left going as it loads
    // (recover), so there is never one here to keep.
    start(job, { replaces = "" } = {}) {
      flush();
      const jobs = fresh(load());
      if (replaces) jobs.stopped = jobs.stopped.filter((s) => s.id !== replaces);
      jobs.running = { ts: now(), ...job };
      return save(jobs);
    },
    // How far it got. The words so far wait a moment; the rest goes now.
    update(id, patch) {
      if (!patch || typeof patch !== "object") return;
      const { partial, ...rest } = patch;
      if (Object.keys(rest).length) {
        flush();
        const jobs = load();
        if (jobs.running?.id !== id) return;
        jobs.running = { ...jobs.running, ...rest };
        save(jobs);
      }
      if (partial === undefined) return;
      pending = pending?.id === id ? { id, patch: { ...pending.patch, partial } } : { id, patch: { partial } };
      if (!timer) timer = setTimeout(flush, every);
    },
    flush,
    // The run is over. "done" forgets it, and any stopped run of the same
    // prompts; "cleared" forgets it too; a reason keeps it as stopped.
    end(id, outcome, extra = {}) {
      flush();
      const jobs = fresh(load());
      const job = jobs.running?.id === id ? jobs.running : null;
      if (!job) return null;
      jobs.running = null;
      let kept = null;
      if (outcome === "done") {
        jobs.stopped = jobs.stopped.filter((s) => !samePrompts(s, job));
      } else if (REASONS.includes(outcome)) {
        kept = cleanJob({ ...job, ...extra, reason: outcome, endedAt: now() });
        if (kept) jobs.stopped = [kept, ...jobs.stopped.filter((s) => s.id !== kept.id)];
      }
      save(jobs);
      return kept;
    },
    // On load: a run still marked as going stopped when the page went, or
    // when its note was left (then it says so).
    recover() {
      flush();
      const jobs = fresh(load());
      if (!jobs.running) return null;
      const job = cleanJob({ ...jobs.running, reason: jobs.running.reason || "reload", endedAt: now() });
      jobs.running = null;
      if (job) jobs.stopped = [job, ...jobs.stopped.filter((s) => s.id !== job.id)];
      save(jobs);
      return job;
    },
    drop(id) {
      flush();
      const jobs = load();
      const before = jobs.stopped.length;
      jobs.stopped = jobs.stopped.filter((s) => s.id !== id);
      if (jobs.stopped.length !== before) save(jobs);
    },
    // The note's runs all go: Clear emptied it.
    clear() {
      pending = null;
      if (timer) clearTimeout(timer);
      timer = null;
      writeJobs(storage, key, empty());
    }
  };
}

// The same note open in another tab may be running one. A run holds the
// note's lock until it ends, and as a page loads it takes a run as stopped
// only when no page holds that lock: one that reloaded let go of it.
export function holdJob(locks, name, until) {
  if (!locks?.request) return;
  locks.request(name, () => until).catch(() => {});
}

export async function recoverFree(store, locks) {
  if (!locks?.request) return store.recover();
  try {
    return await locks.request(store.key, { ifAvailable: true }, (lock) => (lock ? store.recover() : null));
  } catch {
    return null;
  }
}

export function newJobId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

// What History and the status say of a stopped run: where it got to, and
// why it stopped.
export function stoppedText(job) {
  if (!job) return "";
  const why = {
    reload: "the page reloaded",
    stop: "Stop was pressed",
    error: "it failed",
    left: "the note was left",
    loop: "the model kept repeating itself"
  }[job.reason] || "";
  let where;
  if (job.steps > 1) {
    where = `Stopped at step ${job.step + 1} of ${job.steps}${job.label ? ` (${job.label})` : ""}`;
  } else {
    const words = (job.partial.match(/\S+/g) || []).length;
    where = words ? `Stopped ${words} ${words === 1 ? "word" : "words"} in` : "Stopped before the first words";
  }
  return why ? `${where}: ${why}.` : `${where}.`;
}
