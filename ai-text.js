// The text side of Create with AI, apart from the page so it can be tested
// without one: what a prompt asks for, what a streamed answer says, and what
// an error tells a person.

const EDIT_KEYWORDS = /\b(add|edit|modify|change|update|rewrite|improve|fix|remove|delete|replace|insert|make|create|write|put|include|move|merge|split|format|restructure|reorganize|shorten|expand|extend|summarize|translate|convert|transform|rephrase|paraphrase|simplify|elaborate|proofread|correct|revise|refine|polish|enhance|optimize|beautify|clean|append|prepend|swap|rename|number|bold|italicize|underline|highlight|indent|dedent|wrap|unwrap|generate|compose|draft|outline|list|table|heading|title|section|paragraph|sentence|bullet|link|image|code|block|quote|style|theme|tone|voice)\b/i;

// "What is the title?" or "How many items are in the list?" names a title
// or a list, but asks something. Taken as an edit, the answer replaced the
// note. "Do a summary" asks for one, so do and the like count only with a
// question mark; "Can you add a table?" asks for an edit.
const QUESTION_WORD = /^(what|why|how|who|whom|whose|when|where|which)\b/i;
const QUESTION_VERB = /^(is|are|was|were|does|do|did|has|have|had)\b/i;

export function isEditRequest(prompt) {
  return EDIT_KEYWORDS.test(String(prompt || "").toLowerCase().trim());
}

export function isQuestion(prompt) {
  const text = String(prompt || "").trim();
  return QUESTION_WORD.test(text) || (QUESTION_VERB.test(text) && text.includes("?"));
}

// "new" writes a note in an empty one, "edit" rewrites the note, and
// "question" answers in the panel and leaves the note as it is.
export function chooseMode(prompt, draft) {
  if (!String(draft || "").trim()) return "new";
  return !isQuestion(prompt) && isEditRequest(prompt) ? "edit" : "question";
}

// A model that thinks inside its answer starts with <think>...</think>. The
// answer is what comes after it, and nothing while the thinking is still open.
export function stripThink(text) {
  const value = String(text ?? "");
  const match = /^\s*<think>[\s\S]*?(?:<\/think>\s*([\s\S]*))?$/.exec(value);
  if (!match) return value;
  return match[1] ?? "";
}

export function countWords(text) {
  return (String(text || "").match(/\S+/g) || []).length;
}

// One piece of a streamed answer: a string, or an object with the answer's
// next words in content and, from a thinking model, its reasoning apart.
export function deltaParts(value) {
  if (typeof value === "string") return { text: value, reasoning: "" };
  const delta = value && typeof value === "object" ? value : {};
  const text = typeof delta.content === "string" ? delta.content : "";
  let reasoning = "";
  if (typeof delta.reasoning_content === "string") reasoning = delta.reasoning_content;
  else if (typeof delta.reasoning === "string") reasoning = delta.reasoning;
  return { text, reasoning };
}

// The message alone, without what Electron wraps around an error from
// PeerSky ("Error invoking remote method 'llm-chat-stream': Error: ..."), and
// the network's own words for a server that is gone put plainly.
export function errorText(error) {
  const message = String(error?.message || error || "Something went wrong")
    .replace(/^Error invoking remote method '[^']*': /, "")
    .replace(/^[A-Za-z]*Error: /, "")
    .replace(/^Unable to generate chat (stream|completion): /, "Model error: ");
  if (/^(fetch failed|connect ECONNREFUSED)/i.test(message)) return "Could not reach the model. Check that it is running.";
  if (/^(terminated|other side closed|socket hang up)/i.test(message)) return "The answer was cut off. Try again.";
  // The AI mesh gives a request on another device so long in all.
  if (/^The (request|pipeline) took too long/.test(message)) return "The model took too long. The device running it may be busy or slow.";
  // The engine's words come with llama.cpp's own log lines after them.
  if (/^llama\.cpp stopped/.test(message)) return "The model stopped while it was writing.";
  return message;
}

// Errors that the AI settings fix: no model yet, AI turned off, a model that
// cannot be reached, or one that sends the person there.
export function needsSettings(message) {
  return /^(No model yet|LLM API is disabled|Could not reach the model)/.test(message) || /Settings > AI \/ LLMs/.test(message);
}

// Prompts sent together, as one run does them: a new note into an empty one,
// an edit when any of them asks for one, and an answer otherwise.
export function modeFor(prompts, draft) {
  const list = [].concat(prompts).filter((p) => String(p || "").trim());
  if (!String(draft || "").trim()) return "new";
  return list.some((p) => chooseMode(p, draft) === "edit") ? "edit" : "question";
}

// Slides, a deck or a presentation, in so many words.
const SLIDES_WORDS = /\b(slides?|slideshow|slide ?deck|deck|presentation|keynote|powerpoint|pptx?)\b/i;

export function wantsSlides(prompt) {
  return SLIDES_WORDS.test(String(prompt || ""));
}

// What the note takes for slides (noteEditor.js and p2p.js): a line of
// three dashes alone, or <!-- slide -->.
const SLIDE_MARK = /^---$|^<!-- slide -->$/m;

export function hasSlideMarks(text) {
  return SLIDE_MARK.test(String(text || ""));
}

// A line of words a "---" under it makes a heading of, in Markdown. Not a
// list item, a quote, a table row, a heading already, a tag or a code fence.
function isParagraphLine(line) {
  return !!line.trim() && !/^\s{4,}|^\s{0,3}(#{1,6}(\s|$)|>|[*+-]\s|\d{1,9}[.)]\s|<|\*\*\*\s*$|___\s*$|`{3,}|~{3,})|\|/.test(line);
}

// A document a model wrote, without what would make the note show it as
// slides when no one asked for them. A lone "---" is a line across the page
// in Markdown, so it becomes "***", which draws the same line; under a line
// of words it makes that line a heading, so it becomes "## " before it.
// <!-- slide --> goes. In a code block the note still sees the mark, so it
// gets a space after it there, which the code reads the same.
export function withoutSlideMarks(text) {
  const out = [];
  let fence = null;
  for (const line of String(text ?? "").split("\n")) {
    const mark = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
      out.push(line === "---" || line === "<!-- slide -->" ? line + " " : line);
      continue;
    }
    if (mark) {
      fence = mark[1];
      out.push(line);
      continue;
    }
    if (line === "<!-- slide -->") continue;
    if (line === "---") {
      const above = out.length ? out[out.length - 1] : "";
      if (isParagraphLine(above)) out[out.length - 1] = "## " + above.trim();
      else out.push("***");
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
}

const NEW_SLIDES = "For presentation slides: Use '---' to separate slides. Add speaker notes as HTML comments like <!-- Speaker notes: your notes here -->. Each slide should be concise and focused. Example:\n# Title Slide\nYour opening content\n<!-- Speaker notes: Introduce yourself and topic -->\n---\n# Key Points\n- Point 1\n- Point 2\n<!-- Speaker notes: Elaborate on each point -->";
export const EDIT_SLIDES = "For presentation slides: Use '---' to separate slides. Add speaker notes as HTML comments like <!-- Speaker notes: your notes here -->. Example:\n# Title Slide\nContent here\n<!-- Speaker notes: Introduction -->\n---\n# Second Slide\nMore content";

// What the model is told. How slides are written only goes in when slides
// were asked for, or the note being edited is slides: told of "---" for
// everything, a model put it between the parts of a table or a page, and the
// note turned into slides.
export function buildMessages(mode, prompt, draft, memCtx = "", { slides = false } = {}) {
  let systemContent, userContent;
  if (mode === "edit") {
    systemContent = "You are a document editor. Apply the user's edit instruction to the draft below. Return ONLY the complete updated document. Do not add explanations, commentary, or any text outside the document.";
    if (slides) systemContent += "\n\n" + EDIT_SLIDES;
    userContent = "Edit instruction: " + prompt + "\n\nDocument:\n" + draft;
  } else if (mode === "question") {
    systemContent = "The user has a document and wants to ask a question. Answer the question concisely. Do NOT include or repeat the document in your response.";
    userContent = "Question: " + prompt + "\n\nDocument for context:\n" + draft;
  } else {
    systemContent = "You are a helpful assistant. Generate markdown content based on the user's request.";
    if (slides) systemContent += "\n\n" + NEW_SLIDES;
    userContent = prompt;
  }
  return [
    { role: "system", content: systemContent + memCtx },
    { role: "user", content: userContent }
  ];
}
