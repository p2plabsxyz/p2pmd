// History in Local AI: the run going now on top, marked as in progress,
// then the runs that stopped before their end and what AI memory keeps.
// Opening an item only shows it. The editor changes with Use this alone,
// never while a run goes, and Undo brings back what it had. P2PMD and
// PeerPad have the same file, so keep the two alike.

// How much of a prompt the list shows.
export const PROMPT_CHARS = 100;

// The list, in order: the run going now, if any, as { kind: "running",
// prompt, status }; then the runs that stopped ({ kind: "stopped", job },
// ai-job.js) and the prompts AI memory keeps ({ kind: "memory", entry }),
// together, newest first, so a run that just ended is next to the top.
// running: { prompt, status } or null. entries: AI memory's, oldest first,
// as window.llmMemory.list gives them.
export function historyRows({ running = null, stopped = [], entries = [] } = {}) {
  const rows = [];
  const prompt = running ? String(running.prompt || "").trim() : "";
  if (prompt) rows.push({ kind: "running", prompt, status: String(running.status || "") });
  const past = [];
  for (const job of Array.isArray(stopped) ? stopped : []) {
    if (job && typeof job === "object") past.push({ row: { kind: "stopped", job }, at: Number(job.endedAt || job.ts) || 0 });
  }
  const users = (Array.isArray(entries) ? entries : []).filter((e) => e && e.role === "user" && typeof e.content === "string");
  for (let i = users.length - 1; i >= 0; i--) past.push({ row: { kind: "memory", entry: users[i] }, at: Date.parse(users[i].ts) || 0 });
  // Sorting keeps the order of equals: memory newest first as it came.
  past.sort((a, b) => b.at - a.at);
  return rows.concat(past.map((p) => p.row));
}

// A prompt on one line, cut to fit the list.
export function promptLine(text, max = PROMPT_CHARS) {
  const line = String(text || "").replace(/\s+/g, " ").trim();
  return line.length > max ? line.slice(0, max - 1).trimEnd() + "…" : line;
}

// What a run in AI memory made: its session's answer, "" when there is none.
export function resultOf(sessionEntries) {
  const answer = (Array.isArray(sessionEntries) ? sessionEntries : []).find((e) => e && e.role === "assistant" && typeof e.content === "string");
  return answer ? answer.content : "";
}

// Why Use this cannot put an item into the editor now, or "" when it can:
// "empty" when the item has nothing to use, "running" while a run goes,
// "away" while the editor cannot change (P2PMD's host is away).
export function useBlocked({ text = "", running = false, readOnly = false } = {}) {
  if (!String(text).trim()) return "empty";
  if (running) return "running";
  if (readOnly) return "away";
  return "";
}
