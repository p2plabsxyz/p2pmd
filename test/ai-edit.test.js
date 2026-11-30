// A small edit used to make the model write the whole note again, every line
// streaming back in. An edit is now kept to the part it is about, and only
// the lines that differ go into the note (ai-edit.js).
import { describe, it } from "node:test";
import assert from "node:assert/strict";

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
  MAX_HUNKS
} from "../ai-edit.js";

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
function edit(note, ask, output, { then = (text) => text } = {}) {
  const scope = editScope(note, ask);
  const plan = planEdit(note.slice(scope.start, scope.end), output, { note, kind: scope.kind, keepTail: !asksForLess(ask) });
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
    assert.equal(partFor('Rename the heading "Notes" to "Tips".').scope.label, "the “Notes” section");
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
    assert.equal(scope.label, "the heading “Trip to Lisbon”");
    assert.equal(scope.kind, "heading");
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

describe("the changes that go into the note", () => {
  it("are the words that differ, for a typo", () => {
    const { text, applied } = edit(NOTE, "Fix the typo in the Plan section.", "## Plan\n\nWe arrive on Friday and stay for four nights. The hotel is near the river.");
    assert.equal(text, NOTE.replace("nigths", "nights"));
    assert.deepEqual(applied.map((c) => [c.before, c.after]), [["nigths.", "nights."]]);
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
    assert.deepEqual(cut.hunks.map((h) => h.text), ["One!"]);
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
    const { text, applied } = edit(NOTE, "Add a row to the table: Food, 150 EUR.", "## Budget\n\n| Item | Cost |\n| --- | --- |\n| Flights | 250 EUR |\n| Hotel | 480 EUR |\n| Food | 150 EUR |");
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
  it("counts the places changed", () => {
    assert.equal(editSummary(1, "the “Plan” section"), "Changed 1 place in the “Plan” section.");
    assert.equal(editSummary(3, "the note"), "Changed 3 places in the note.");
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
