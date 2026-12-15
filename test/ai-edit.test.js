// A small edit used to make the model write the whole note again, every line
// streaming back in. An edit is now kept to the part it is about, and only
// the lines that differ go into the note (ai-edit.js).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  editScope,
  sectionsOf,
  editMessages,
  cleanRewrite,
  diffHunks,
  planEdit,
  hunksFor,
  applyHunk,
  placeHunk,
  undoHunks,
  editSummary,
  asksForLess,
  editTokens,
  asksAboutTitle,
  newTitleIn,
  titleLine,
  asksToAddOnly,
  addsAtStart,
  changedWords,
  appliedWords,
  editProgress,
  MAX_HUNKS,
  EDIT_PRESENCE_PENALTY
} from "../ai-edit.js";
import { modeFor } from "../ai-text.js";

const NOTE = `# Trip to Lisbon

## Plan

We arrive on Friday and stay for four nigths. The hotel is near the river.

## Budget

| Item | Cost |
| --- | --- |
| Flights | 220 EUR |
| Hotel | 480 EUR |

## Packing list

- Passport
- Charger
- Umbrella
- Sunscreen

## Notes

The tram 28 is crowded in the afternoon, so we go early in the morning.
`;

const partFor = (ask, selection) => {
  const scope = editScope(NOTE, ask, selection);
  return { scope, part: NOTE.slice(scope.start, scope.end) };
};

// The whole edit, as the page does it: plan, then each change at its place.
// A title given word for word goes in without the model.
function edit(note, ask, output, { then = (text) => text } = {}) {
  const scope = editScope(note, ask);
  const part = note.slice(scope.start, scope.end);
  const plan = planEdit(part, scope.title ? titleLine(scope, part) : output, { note, kind: scope.kind, keepTail: !asksForLess(ask), addOnly: asksToAddOnly(ask), atStart: addsAtStart(ask) });
  let text = note;
  let shift = 0;
  const applied = [];
  let missed = 0;
  for (const hunk of hunksFor(note, scope, plan.hunks || [])) {
    text = then(text);
    const done = applyHunk(text, hunk, shift);
    if (!done) {
      missed++;
      continue;
    }
    shift = done.start - hunk.at + hunk.after.length - hunk.before.length;
    applied.push({ start: done.start, before: hunk.before, after: hunk.after, lead: hunk.lead });
    text = done.text;
  }
  return { text, applied, missed, plan, scope };
}

describe("the part of the note an edit is about", () => {
  it("is the section the instruction names", () => {
    assert.equal(partFor("Fix the typo in the Plan section.").part, "## Plan\n\nWe arrive on Friday and stay for four nigths. The hotel is near the river.");
    // A heading named for a new name is that heading's line, the name as given.
    assert.deepEqual(partFor('Rename the heading "Notes" to "Tips".').scope, { kind: "heading", start: NOTE.indexOf("## Notes"), end: NOTE.indexOf("## Notes") + 8, label: "the heading “Notes”", title: "Tips" });
    assert.ok(partFor("Add a paragraph after the Plan section about a day trip to Sintra.").part.startsWith("## Plan"));
    assert.ok(partFor("Translate the Notes section to Spanish.").part.startsWith("## Notes"));
  });

  it("is the section that holds what the instruction is about", () => {
    assert.ok(partFor("Add a row to the table: Food, 150 EUR.").part.startsWith("## Budget"));
    assert.ok(partFor("Delete Umbrella from the packing list.").part.startsWith("## Packing list"));
  });

  it("ends before the blank lines that part it from the next section", () => {
    const { scope } = partFor("Fix the typo in the Plan section.");
    assert.equal(NOTE.slice(scope.end, scope.end + 11), "\n\n## Budget");
  });

  it("is the whole note when nothing says where, or it says everywhere", () => {
    assert.equal(editScope(NOTE, "Make it shorter.").kind, "note");
    // Without the blank line at the note's end, which would come back as a change.
    assert.equal(editScope(NOTE, "Make it shorter.").end, NOTE.length - 1);
    assert.equal(editScope(NOTE, "Fix all typos.").kind, "note");
    assert.equal(editScope(NOTE, "Rename Plan to Schedule everywhere.").kind, "note");
    assert.equal(editScope("No headings here.\n\nJust words.", "Fix the typo in words").kind, "note");
  });

  it("is the whole note when two sections fit as well", () => {
    const two = "# A\n\n## Costs in May\n\nRent.\n\n## Costs in June\n\nRent.\n";
    assert.equal(editScope(two, "Add food to the costs.").kind, "note");
    assert.equal(editScope(two, "Add food to the costs in June.").label, "the “Costs in June” section");
  });

  it("is the section named as one, though the instruction says another heading's word", () => {
    const plan = "# Garden app\n\n## Ideas\n\n- A map of gardens\n\n## Budget\n\n2000 EUR.\n\n## Risks\n\nFew people sign up in winter.\n";
    assert.equal(editScope(plan, "Add two ideas to fix the risks in the Risks section.").label, "the “Risks” section");
    assert.equal(editScope(plan, "Under Risks, add two ideas to fix them.").label, "the “Risks” section");
    assert.equal(editScope(plan, "Add two ideas to the risks.").kind, "note");
  });

  it("is the heading's own line for a title with sections under it", () => {
    const { scope, part } = partFor("Change the title to Trip to Porto");
    assert.equal(part, "# Trip to Lisbon");
    assert.equal(scope.label, "the title");
    assert.equal(scope.kind, "heading");
    assert.equal(scope.title, "Trip to Porto");
    assert.equal(titleLine(scope, part), "# Trip to Porto");
    // Asked for the heading alone, and its marks put back when left out.
    assert.match(editMessages("Change the title to Trip to Porto", part, "", { heading: true })[0].content, /Return ONLY the new heading line/);
    assert.deepEqual(planEdit(part, "Trip to Porto", { note: NOTE, kind: "heading" }).hunks, [{ start: 10, end: 16, text: "Porto" }]);
    assert.deepEqual(planEdit(part, "# Trip to Porto\n\nHere it is.", { note: NOTE, kind: "heading" }).text, "# Trip to Porto");
  });

  it("is the text selected in the note, by whole lines", () => {
    const from = NOTE.indexOf("Charger");
    const { scope, part } = partFor("Make these two one line.", { selStart: from + 2, selEnd: NOTE.indexOf("Umbrella") + 3 });
    assert.equal(scope.kind, "selection");
    assert.equal(part, "- Charger\n- Umbrella");
    assert.equal(editScope(NOTE, "Fix the typo in the Plan section.", { selStart: 5, selEnd: 5 }).kind, "section");
  });

  it("takes a section with the ones under it", () => {
    const nested = "# Doc\n\n## Setup\n\nIntro.\n\n### Linux\n\napt.\n\n### Mac\n\nbrew.\n\n## Usage\n\nRun it.\n";
    const sections = sectionsOf(nested);
    assert.equal(nested.slice(sections[1].start, sections[1].end), "## Setup\n\nIntro.\n\n### Linux\n\napt.\n\n### Mac\n\nbrew.");
    const scope = editScope(nested, "Translate the Setup section to German.");
    assert.ok(nested.slice(scope.start, scope.end).endsWith("brew."));
    assert.equal(editScope(nested, "In the Mac section, use MacPorts.").label, "the “Mac” section");
  });
});

describe("what the model is asked", () => {
  it("is to write the part again, and nothing else of the note goes to it", () => {
    const { part } = partFor("Fix the typo in the Plan section.");
    const [system, user] = editMessages("Fix the typo in the Plan section.", part);
    assert.match(system.content, /Return ONLY the complete updated part/);
    assert.ok(user.content.includes("four nigths"));
    assert.ok(!user.content.includes("Packing list"));
    assert.equal(editTokens(part), 742);
    assert.equal(editTokens(""), 700);
    assert.equal(editTokens("x".repeat(20_000)), 4096);
  });
});

describe("what an edit runs with", () => {
  // Qwen3.5's model card asks for a presence penalty of 1.5, which PeerSky
  // puts in where a request names none. It pushed Qwen3.5 0.8B off the words
  // it was to write again: it pasted today's date and the ask into notes.
  it("is no presence penalty, whichever part of the note it is about", async () => {
    assert.equal(EDIT_PRESENCE_PENALTY, 0);
    const untitled = "Call the plumber today, it is urgent.\nThe kitchen tap has been leaking since Monday.\n";
    const line = NOTE.indexOf("We arrive on Friday");
    const asks = [
      [untitled, "Add a title.", {}, "title"],
      [NOTE, "Write the title in capital letters.", {}, "heading"],
      [NOTE, "Fix the typo in the Plan section.", {}, "section"],
      [NOTE, "Make it bold.", { selStart: line, selEnd: line + 19 }, "selection"],
      [NOTE, "Add a cat emoji after the second sentence.", {}, "note"]
    ];
    for (const [note, ask, selection, kind] of asks) {
      assert.equal(modeFor(ask, note), "edit", ask);
      assert.equal(editScope(note, ask, selection).kind, kind, ask);
    }
    // Each goes with the one request ai-generator.js makes for an edit.
    const generator = await readFile(new URL("../ai-generator.js", import.meta.url), "utf8");
    const request = generator.slice(generator.indexOf("const args = { messages, temperature: 0.6"), generator.indexOf("await streamChat(args"));
    assert.match(request, /\n\s+if \(mode === "edit"\) args\.presencePenalty = EDIT_PRESENCE_PENALTY;\n/);
  });
});

describe("the changes that go into the note", () => {
  it("are the words that differ, for a typo", () => {
    const { text, applied } = edit(NOTE, "Fix the typo in the Plan section.", "## Plan\n\nWe arrive on Friday and stay for four nights. The hotel is near the river.");
    assert.equal(text, NOTE.replace("nigths", "nights"));
    assert.deepEqual(applied.map((c) => [c.before, c.after]), [["nigths", "nights"]]);
  });

  it("are one line, for a heading with a new name", () => {
    const { text, applied } = edit(NOTE, 'Rename the heading "Notes" to "Tips".', "## Tips\n\nThe tram 28 is crowded in the afternoon, so we go early in the morning.");
    assert.equal(text, NOTE.replace("## Notes", "## Tips"));
    assert.equal(applied.length, 1);
  });

  it("are the new row alone, though the model wrote the table's rule its own way and left the heading out", () => {
    const { text, applied } = edit(NOTE, "Add a row to the table: Food, 150 EUR.", "| Item | Cost |\n| :--- | :--- |\n| Flights | 220 EUR |\n| Hotel | 480 EUR |\n| Food | 150 EUR |");
    assert.equal(text, NOTE.replace("| Hotel | 480 EUR |\n", "| Hotel | 480 EUR |\n| Food | 150 EUR |\n"));
    assert.deepEqual(applied.map((c) => [c.before, c.after]), [["", "\n| Food | 150 EUR |"]]);
  });

  it("are the new paragraph alone, after the section", () => {
    const { text } = edit(NOTE, "Add a paragraph after the Plan section about a day trip to Sintra.", "## Plan\n\nWe arrive on Friday and stay for four nigths. The hotel is near the river.\n\nOn Sunday we take the train to Sintra for the day.");
    assert.equal(text, NOTE.replace("river.\n", "river.\n\nOn Sunday we take the train to Sintra for the day.\n"));
  });

  it("are the one item, for a list item taken out", () => {
    const { text, applied } = edit(NOTE, "Delete Umbrella from the packing list.", "- Passport\n- Charger\n- Sunscreen");
    assert.equal(text, NOTE.replace("- Umbrella\n", ""));
    assert.equal(applied.length, 1);
  });

  it("are the section's lines, for a translation", () => {
    const { text } = edit(NOTE, "Translate the Notes section to Spanish.", "## Notas\n\nEl tranvía 28 va lleno por la tarde, así que vamos temprano.");
    assert.ok(text.endsWith("## Notas\n\nEl tranvía 28 va lleno por la tarde, así que vamos temprano.\n"));
    assert.ok(text.startsWith(NOTE.slice(0, NOTE.indexOf("## Notes"))));
  });

  it("are none when the model wrote the part again as it was", () => {
    const { part } = partFor("Fix the typo in the Plan section.");
    assert.deepEqual(planEdit(part, part + "\n", { note: NOTE, kind: "section" }).hunks, []);
    assert.deepEqual(planEdit(part, "```markdown\n" + part + "\n```", { note: NOTE, kind: "section" }).hunks, []);
  });

  it("go in as one when there are too many to show one by one", () => {
    const before = Array.from({ length: 120 }, (_, i) => `line ${i}`).join("\n");
    const after = before.split("\n").map((l, i) => (i % 2 ? l : l + "!")).join("\n");
    const { hunks } = planEdit(before, after);
    assert.equal(hunks.length, 1);
    assert.ok(diffHunks(before, after).length > MAX_HUNKS);
  });

  it("leave lines that only moved their spaces at the end alone", () => {
    assert.deepEqual(diffHunks("a  \nb\nc", "a\nb\nc"), []);
    assert.deepEqual(diffHunks("", "new"), [{ start: 0, end: 0, text: "new" }]);
    assert.deepEqual(diffHunks("a\nb", "a"), [{ start: 1, end: 3, text: "" }]);
  });
});

describe("an answer that cannot go in as it is", () => {
  it("is turned away when the model wrote on past its part, into other sections", () => {
    const { part } = partFor("Fix the typo in the Plan section.");
    const strayed = NOTE.replace("nigths", "nights");
    assert.deepEqual(planEdit(part, strayed, { note: NOTE, kind: "section" }), { reject: "strayed" });
    assert.deepEqual(planEdit(part, "  ", { note: NOTE, kind: "section" }), { reject: "empty" });
  });

  it("keeps the end of the part when the answer stopped short", () => {
    const part = "## Log\n\nOne.\n\nTwo.\n\nThree.\n\nFour.";
    const cut = planEdit(part, "## Log\n\nOne!\n\nTwo.", { kind: "section", keepTail: true });
    assert.equal(cut.cut, true);
    assert.deepEqual(cut.hunks.map((h) => h.text), ["!"]);
    // Asked for less, the end goes.
    assert.equal(asksForLess("Shorten the Log section"), true);
    assert.equal(asksForLess("Fix the typo"), false);
    assert.equal(planEdit(part, "## Log\n\nOne!\n\nTwo.", { kind: "section", keepTail: false }).hunks.length, 2);
  });

  it("takes the whole part out when the model says DELETED", () => {
    const { text } = edit(NOTE, "Delete the Packing list section.", "DELETED");
    assert.ok(!text.includes("Packing list"));
    assert.ok(text.includes("## Budget") && text.includes("## Notes"));
  });
});

describe("with someone else writing in the note meanwhile", () => {
  it("puts each change where its text is by then, and keeps theirs", () => {
    const theirs = (text) => (text.includes("PEER") ? text : text.replace("# Trip to Lisbon\n", "# Trip to Lisbon\n\nPEER wrote this line while the AI was writing.\n"));
    const { text, missed } = edit(NOTE, "Fix the typo in the Plan section.", "## Plan\n\nWe arrive on Friday and stay for four nights. The hotel is near the river.", { then: theirs });
    assert.equal(missed, 0);
    assert.ok(text.includes("PEER wrote this line"));
    assert.ok(text.includes("four nights.") && !text.includes("nigths"));
  });

  it("leaves a change out when its text is gone, and counts it", () => {
    const theirs = (text) => text.replace("four nigths.", "five nights!");
    const { text, missed, applied } = edit(NOTE, "Fix the typo in the Plan section.", "## Plan\n\nWe arrive on Friday and stay for four nights. The hotel is near the river.", { then: theirs });
    assert.equal(missed, 1);
    assert.equal(applied.length, 0);
    assert.ok(text.includes("five nights!"));
  });

  it("finds the nearest place when the same words come twice", () => {
    const note = "- milk\n- eggs\n\nLater:\n\n- milk\n- rice\n";
    assert.deepEqual(placeHunk(note, { before: "- milk" }, 25), { start: 23, end: 29 });
    assert.deepEqual(placeHunk(note, { before: "- milk" }, 2), { start: 0, end: 6 });
    assert.equal(placeHunk(note, { before: "- bread" }, 2), null);
    assert.deepEqual(placeHunk("ab", { before: "", lead: "a" }, 9), { start: 1, end: 1 });
  });
});

describe("Undo", () => {
  it("puts the note back exactly as it was", () => {
    const { text, applied } = edit(NOTE, "Update the table: flights cost 250 EUR now, and add Food, 150 EUR.", "## Budget\n\n| Item | Cost |\n| --- | --- |\n| Flights | 250 EUR |\n| Hotel | 480 EUR |\n| Food | 150 EUR |");
    assert.equal(applied.length, 2);
    assert.notEqual(text, NOTE);
    assert.deepEqual(undoHunks(text, applied), { text: NOTE, missed: 0 });
  });

  it("keeps what someone wrote elsewhere since, and takes back only the AI's", () => {
    const { text, applied } = edit(NOTE, "Fix the typo in the Plan section.", "## Plan\n\nWe arrive on Friday and stay for four nights. The hotel is near the river.");
    const later = text.replace("- Passport", "- Passport and visa");
    const undone = undoHunks(later, applied);
    assert.equal(undone.missed, 0);
    assert.equal(undone.text, NOTE.replace("- Passport", "- Passport and visa"));
  });

  it("says so when the AI's words were changed again", () => {
    const { text, applied } = edit(NOTE, "Fix the typo in the Plan section.", "## Plan\n\nWe arrive on Friday and stay for four nights. The hotel is near the river.");
    assert.equal(undoHunks(text.replace("four nights.", "four evenings."), applied).missed, 1);
  });
});

describe("what is said after", () => {
  it("counts the words changed, and places for marks alone", () => {
    assert.equal(editSummary(1, "the “Plan” section", 1), "Changed 1 word in the “Plan” section.");
    assert.equal(editSummary(3, "the note", 2), "Changed 3 words in the note.");
    assert.equal(editSummary(0, "the note", 2), "Changed 2 places in the note.");
    assert.equal(editSummary(0, "the note"), "Nothing in the note was changed.");
    assert.equal(cleanRewrite("## A\n\nold", "new"), "## A\n\nnew");
  });
});

describe("what the model says around its part", () => {
  it("never goes into the note", () => {
    const { text, applied } = edit(NOTE, "Add a row to the table: Food, 150 EUR.",
      "Here is the updated section with the new row:\n\n```markdown\n## Budget\n\n| Item | Cost |\n| --- | --- |\n| Flights | 220 EUR |\n| Hotel | 480 EUR |\n| Food | 150 EUR |\n```\n\nLet me know if you'd like any other changes!");
    assert.equal(applied.length, 1);
    assert.equal(text, NOTE.replace("| Hotel | 480 EUR |\n", "| Hotel | 480 EUR |\n| Food | 150 EUR |\n"));
    assert.equal(cleanRewrite("## A\n\nold", "Sure! Here's the revised part:\n\n## A\n\nnew"), "## A\n\nnew");
  });

  it("is not taken for the new heading", () => {
    const part = "# Trip to Lisbon";
    assert.equal(planEdit(part, "Here's the new heading:\n\n# Trip to Porto", { note: NOTE, kind: "heading" }).text, "# Trip to Porto");
  });
});

// A note whose headings share no word with "change the title of doc": the
// ask went to the whole note, and the 0.8B model gave back "ABC" alone, which
// came up to be put in as one more line.
const WATER = `# The Water Cycle

Water moves between the sea, the air and the land all the time.

## Evaporation

The sun warms the surface of oceans, lakes and rivers. Some of the water turns into vapour and rises into the air. Plants also give off water through their leaves.

## Changes in the cycle

A warmer climate speeds the cycle up.

## Key words

- Evaporation
- Condensation
`;

describe("the note's title, asked for by name", () => {
  it("is the main heading's line, with the title given going in as it is, the rest untouched", () => {
    const ask = 'change the title of doc to "ABC"';
    assert.deepEqual(editScope(WATER, ask), { kind: "heading", start: 0, end: 17, label: "the title", title: "ABC" });
    const { text, applied } = edit(WATER, ask, "ABC");
    assert.equal(text, WATER.replace("# The Water Cycle", "# ABC"));
    assert.equal(applied.length, 1);
    // Said in other ways.
    for (const [said, title] of [["rename this note to Porto plan.", "Porto plan"], ['Call this note "ABC"', "ABC"], ["the title should be ABC", "ABC"], ["change the name of the doc to ABC", "ABC"], ["Change the title to Trip to Porto", "Trip to Porto"], ["set the title: Rain and Snow", "Rain and Snow"]]) {
      assert.equal(editScope(WATER, said).title, title, said);
      assert.equal(editScope(WATER, said).label, "the title", said);
    }
    assert.equal(newTitleIn('change the title "Go to Rome" to "Go to Paris"'), "Go to Paris");
  });

  it("goes to the model when the ask says what the title should be like", () => {
    for (const said of ["make the title shorter", "put an emoji in the title", "add an emoji to the title", "change the title to something catchier", "translate the title to Spanish", "set the title to today's date", "Change the title to be more catchy", "Make the title bold"]) {
      const scope = editScope(WATER, said);
      assert.equal(scope.label, "the title", said);
      assert.equal(scope.title, undefined, said);
    }
  });

  it("is not the title for what goes near it, other titles, or more than the title", () => {
    assert.equal(asksAboutTitle("add a paragraph under the title"), false);
    assert.equal(asksAboutTitle("add an emoji after the title"), true);
    assert.equal(asksAboutTitle("make all section titles bold"), false);
    assert.equal(asksAboutTitle("use title case for the headings"), false);
    assert.equal(asksAboutTitle("give the table a title"), false);
    assert.equal(asksAboutTitle("add a title to the table"), false);
    assert.equal(asksAboutTitle("change the title to ABC and add a summary"), false);
    assert.notEqual(editScope(WATER, "add a paragraph under the title").label, "the title");
    // "the" and "change" are not the "Changes in the cycle" heading's.
    assert.equal(editScope(WATER, "change the title to ABC and add a summary").kind, "note");
  });

  it("is a new heading on top of a note with none", () => {
    const plain = "Water moves between the sea and the air.\n\nIt matters.\n";
    const scope = editScope(plain, 'change the title of doc to "ABC"');
    assert.deepEqual(scope, { kind: "title", start: 0, end: 0, label: "the title", title: "ABC" });
    assert.equal(edit(plain, 'change the title of doc to "ABC"', "").text, "# ABC\n\n" + plain);
    // Without a title given, the model writes one from the note.
    const [system, user] = editMessages("add a title", "", "", { titleOf: plain });
    assert.match(system.content, /Return ONLY the title/);
    assert.ok(user.content.includes("Water moves"));
    assert.deepEqual(planEdit("", "Title: The Water Cycle\n\nMore words.", { kind: "title" }).hunks, [{ start: 0, end: 0, text: "# Title: The Water Cycle\n\n" }]);
    assert.deepEqual(planEdit("", "## Sea and Air", { kind: "title" }).hunks, [{ start: 0, end: 0, text: "# Sea and Air\n\n" }]);
    // Under front matter.
    assert.equal(editScope("---\ntags: a\n---\n\nText.\n", "rename this note to X").start, 17);
  });

  it("is another section's heading when the ask names that section", () => {
    const scope = editScope(WATER, 'change the title of the Evaporation section to "Vapour"');
    assert.equal(scope.label, "the heading “Evaporation”");
    assert.equal(scope.title, "Vapour");
    assert.equal(edit(WATER, 'change the title of the Evaporation section to "Vapour"', "").text, WATER.replace("## Evaporation", "## Vapour"));
  });
});

describe("a small edit stays small", () => {
  it("changes only the words that differ, though the model wrote a whole paragraph again", () => {
    const ask = "Fix the spelling in the Evaporation section.";
    const output = WATER.slice(WATER.indexOf("## Evaporation"), WATER.indexOf("\n\n## Changes")).replace("warms", "heats").replace("vapour", "vapor");
    const { text, applied } = edit(WATER, ask, output);
    assert.equal(text, WATER.replace("warms", "heats").replace("vapour", "vapor"));
    assert.deepEqual(applied.map((c) => [c.before, c.after]), [["warms", "heats"], ["vapour", "vapor"]]);
    assert.equal(appliedWords(applied), 2);
  });

  it("keeps all that was there for an ask to add, when the model gave back the addition alone", () => {
    const ask = "put an emoji next to the evaporation part";
    assert.equal(asksToAddOnly(ask), true);
    const { text, applied } = edit(WATER, ask, "☁️");
    assert.equal(text, WATER.replace("through their leaves.", "through their leaves. ☁️"));
    assert.equal(appliedWords(applied), 1);
    // Or when it left a paragraph out and added nothing.
    const whole = edit(WATER, "add an emoji at the end of the first sentence", WATER.replace("Water moves between the sea, the air and the land all the time.\n\n", ""));
    assert.equal(whole.text, WATER);
    assert.equal(whole.applied.length, 0);
    // And for the title.
    assert.equal(edit(WATER, "add an emoji to the title", "💧").text, WATER.replace("# The Water Cycle", "# The Water Cycle 💧"));
    assert.equal(edit(WATER, "put an emoji before the title", "💧").text, WATER.replace("# The Water Cycle", "# 💧 The Water Cycle"));
  });

  // What the 0.8B model gave back, asked for an emoji next to Evaporation.
  it("puts an emoji where the model wrote it, and keeps the rest", () => {
    const ask = "put an emoji next to the evaporation part";
    const section = WATER.slice(WATER.indexOf("## Evaporation"), WATER.indexOf("\n\n## Condensation"));
    // The heading without its marks, and nothing after it.
    assert.equal(edit(WATER, ask, "☁️ Evaporation").text, WATER.replace("## Evaporation", "## ☁️ Evaporation"));
    // The heading alone: the emoji goes after it, not into the paragraph.
    assert.equal(edit(WATER, ask, "## Evaporation ☁️").text, WATER.replace("## Evaporation", "## Evaporation ☁️"));
    // Two emojis in the paragraph, and the rest of it cut off.
    const cut = section.replace("The sun", "☀️ The sun").replace("rivers. Some", "rivers. 🌬️ Some").slice(0, 140);
    const two = edit(WATER, ask, cut);
    assert.equal(two.text, WATER.replace("The sun", "☀️ The sun").replace("rivers. Some", "rivers. 🌬️ Some"));
    assert.equal(appliedWords(two.applied), 2);
    // Before a full stop, and in place of a word, which stays.
    const first = "add an emoji at the end of the first sentence";
    assert.equal(edit(WATER, first, WATER.replace("all the time.", "all the time 🌊.")).text, WATER.replace("all the time.", "all the time 🌊."));
    assert.equal(edit(WATER, first, WATER.replace("the sea,", "the 🌊,")).text, WATER.replace("the sea,", "the sea 🌊,"));
  });

  it("puts in what was added and nothing the model wrote another way", () => {
    const part = WATER.slice(WATER.indexOf("## Key words"), WATER.trimEnd().length);
    const output = "## Key words\n\n- Evaporating\n- Condensation\n- Precipitation";
    const { text } = edit(WATER, "Add precipitation to the key words list.", output);
    assert.equal(text, WATER.replace(part, part + "\n- Precipitation"));
    // An ask that also changes is not one only to add.
    assert.equal(asksToAddOnly("Add a row and fix the typo"), false);
    assert.equal(asksToAddOnly("Shorten it and add a line"), false);
    assert.equal(asksToAddOnly("Put the list in order"), false);
  });

  // Each change found its place by the text before it in the note as it
  // was, though the changes before it had gone in by then: an emoji after a
  // changed word was left out, and Undo missed a change.
  it("puts in every change after another, and Undo takes them all out", () => {
    const cat = String.fromCodePoint(0x1F431);
    for (const [note, output] of [
      ["I like cats.\n\nMore text here.\n", `I love cats ${cat}.\n\nMore text here.\n`],
      ["I like cats.\nMore here.\n", "I love cats\nMore here.\n"]
    ]) {
      const { text, applied, missed } = edit(note, "Change like to love.", output);
      assert.equal(missed, 0);
      assert.equal(text, output);
      assert.equal(applied.length, 2);
      assert.deepEqual(undoHunks(text, applied), { text: note, missed: 0 });
    }
  });

  it("puts small changes where they go, a few hundred times over", () => {
    let seed = 11;
    const random = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const pick = (list) => list[Math.floor(random() * list.length)];
    const words = "the water cycle moves water between land sea and sky rain falls from clouds sun heats the sea".split(" ");
    const marks = ["\u{1F327}", "\u2600\uFE0F", "\u{1F44D}\u{1F3FD}", "\u{1F30A}", "!", ","];
    const sentence = () => Array.from({ length: 4 + Math.floor(random() * 8) }, () => pick(words)).join(" ") + ".";
    let edits = 0;
    let missed = 0;
    let wrong = 0;
    let undone = 0;
    for (let k = 0; k < 300; k++) {
      const part = "# Notes\n\n" + Array.from({ length: 1 + Math.floor(random() * 4) }, () => sentence() + " " + sentence()).join("\n\n") + "\n";
      // One word changed, and an emoji or a mark added just after it.
      const said = part.split(" ");
      const i = 3 + Math.floor(random() * (said.length - 4));
      said[i] = pick(words) === said[i] ? said[i] + "s" : pick(words);
      const j = Math.min(said.length - 1, i + 1 + Math.floor(random() * 2));
      said[j] += " " + pick(marks);
      const plan = planEdit(part, said.join(" "), { kind: "note", note: part });
      if (plan.reject) continue;
      edits++;
      let text = part;
      let shift = 0;
      let gone = 0;
      const applied = [];
      for (const hunk of hunksFor(part, { start: 0, end: part.length }, plan.hunks)) {
        const done = applyHunk(text, hunk, shift);
        if (!done) {
          gone++;
          continue;
        }
        shift = done.start - hunk.at + hunk.after.length - hunk.before.length;
        applied.push({ start: done.start, before: hunk.before, after: hunk.after, lead: hunk.lead });
        text = done.text;
      }
      if (gone) missed++;
      else if (text !== plan.text) wrong++;
      const back = undoHunks(text, applied);
      if (!gone && (back.missed || back.text !== part)) undone++;
    }
    assert.ok(edits > 250, `only ${edits} edits`);
    assert.deepEqual({ missed, wrong, undone }, { missed: 0, wrong: 0, undone: 0 });
  });

  it("says how far along it is as a share of the part, never a count of words", () => {
    assert.equal(editProgress("", "abcd"), "1%");
    assert.equal(editProgress("ab", "abcd"), "50%");
    assert.equal(editProgress("abcdefgh", "abcd"), "99%");
    assert.equal(editProgress("ab", ""), "");
    assert.equal(changedWords("vapour", "vapor"), 1);
    assert.equal(changedWords("", " 💧"), 1);
    assert.equal(changedWords(",", ""), 0);
    assert.equal(changedWords("the hotel", "a new motel"), 3);
  });
});
