// The keys that move inline slides, apart from the page so it can be tested
// without one.
//
// Keys typed into a field are the field's own. Slides took Space, the
// arrows, Home and End from every field but the note, so once a note had
// turned into slides, the AI prompt, the title and the fetch box lost their
// spaces. A button or a link keeps Space too, to press it.
const FIELDS = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
const PRESSABLE = "button, a[href], summary, [role='button'], [role^='menuitem']";

const MOVES = {
  ArrowLeft: "previous",
  ArrowUp: "previous",
  ArrowRight: "next",
  ArrowDown: "next",
  " ": "next",
  Home: "first",
  End: "last",
  Escape: "exit"
};

// What a key does to the slides, or null when it is not theirs.
export function slideKeyFor(event) {
  const move = MOVES[event?.key];
  if (!move) return null;
  if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return null;
  const target = typeof event.target?.closest === "function" ? event.target : null;
  if (target?.closest(FIELDS)) return null;
  if (event.key === " " && target?.closest(PRESSABLE)) return null;
  return move;
}
