import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays, buildIcs, generateSessions, isValidDate, memberNextDates, nextRotationIndex, nextWeekday,
  normalizeData, safePdfPath, safeUrl, splitByToday, updateSession, weekdayOf, zonedToUtc, emptySession,
} from "../js/core.js";

const M = ["A", "B", "C"];

test("date helpers", () => {
  assert.equal(addDays("2026-12-28", 7), "2027-01-04");
  assert.equal(weekdayOf("2026-11-30"), 1);
  assert.equal(nextWeekday("2026-11-29", 1), "2026-11-30");
  assert.equal(nextWeekday("2026-11-30", 1), "2026-11-30");
  assert.equal(nextWeekday("2026-11-30", 1, false), "2026-12-07");
  assert.ok(isValidDate("2027-02-28"));
  assert.ok(!isValidDate("2027-02-30"));
  assert.ok(!isValidDate("x"));
});

test("zonedToUtc handles DST in New York", () => {
  assert.equal(zonedToUtc("2026-12-07", "13:00", "America/New_York").toISOString(), "2026-12-07T18:00:00.000Z");
  assert.equal(zonedToUtc("2027-06-07", "13:00", "America/New_York").toISOString(), "2027-06-07T17:00:00.000Z");
});

test("generateSessions rotates and skips", () => {
  const s = generateSessions({ startDate: "2026-11-29", count: 4, members: M, skipDates: ["2026-12-07"], existingDates: ["2026-12-14"] });
  assert.deepEqual(s.map((x) => [x.date, x.presenter]), [
    ["2026-11-30", "A"], ["2026-12-21", "B"], ["2026-12-28", "C"], ["2027-01-04", "A"],
  ]);
  assert.throws(() => generateSessions({ startDate: "bad", count: 1, members: M }));
  assert.throws(() => generateSessions({ startDate: "2026-11-30", count: 1, members: [] }));
});

test("nextRotationIndex continues after last non-cancelled presenter", () => {
  const sessions = [emptySession("2026-11-30", "A"), { ...emptySession("2026-12-07", "B") }, { ...emptySession("2026-12-14", "C"), cancelled: true }];
  assert.equal(nextRotationIndex(sessions, M), 2);
  assert.equal(nextRotationIndex([], M), 0);
  assert.equal(nextRotationIndex([emptySession("2026-11-30", "C")], M), 0);
});

test("normalizeData sanitises untrusted input", () => {
  const d = normalizeData({
    settings: { startTime: "25:00", weekday: 9 },
    members: ["A", "A", " ", 5, "B"],
    sessions: [
      { date: "2026-12-07", presenter: "B", paper: { url: "javascript:alert(1)", pdf: "../etc/passwd" } },
      { date: "2026-11-30", presenter: "A" },
      { date: "2026-11-30", presenter: "dup" },
      { date: "nope" },
    ],
  });
  assert.equal(d.settings.startTime, "13:00");
  assert.equal(d.settings.weekday, 1);
  assert.deepEqual(d.members, ["A", "B"]);
  assert.deepEqual(d.sessions.map((s) => s.date), ["2026-11-30", "2026-12-07"]);
  assert.equal(d.sessions[1].paper.url, "");
  assert.equal(d.sessions[1].paper.pdf, "");
  assert.equal(normalizeData(null).sessions.length, 0);
});

test("url / pdf path validation", () => {
  assert.equal(safeUrl("https://doi.org/10.1/x"), "https://doi.org/10.1/x");
  assert.equal(safeUrl("data:text/html,hi"), "");
  assert.equal(safePdfPath("papers/2026-12-07.pdf"), "papers/2026-12-07.pdf");
  assert.equal(safePdfPath("papers/../x.pdf"), "");
});

test("split, member next dates, updateSession", () => {
  const data = normalizeData({ members: M, sessions: generateSessions({ startDate: "2026-11-30", count: 4, members: M }) });
  const { upcoming, past } = splitByToday(data.sessions, "2026-12-07");
  assert.equal(past.length, 1);
  assert.equal(upcoming[0].date, "2026-12-07");
  const next = memberNextDates(data, "2026-12-07");
  assert.deepEqual([...next], [["A", "2026-12-21"], ["B", "2026-12-07"], ["C", "2026-12-14"]]);
  const u = updateSession(data, "2026-12-07", { paper: { title: "T" } });
  assert.equal(u.sessions[1].paper.title, "T");
  assert.equal(u.sessions[1].paper.authors, "");
  assert.equal(data.sessions[1].paper.title, "", "original not mutated");
});

test("buildIcs emits events in UTC, skips cancelled, escapes text", () => {
  const data = normalizeData({
    settings: { title: "JC", location: "Room 1, Floor 2" },
    sessions: [
      { date: "2026-12-07", presenter: "A", paper: { title: "Genes; and, more" } },
      { date: "2026-12-14", presenter: "B", cancelled: true },
    ],
  });
  const ics = buildIcs(data, "", new Date("2026-11-29T00:00:00Z"));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.match(ics, /DTSTART:20261207T180000Z/);
  assert.match(ics, /DTEND:20261207T190000Z/);
  assert.ok(ics.includes("Genes\\; and\\, more"));
  assert.ok(ics.includes("LOCATION:Room 1\\, Floor 2"));
  assert.ok(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75));
});

import { applyOrder, cancelAndShift, pdfPathFor, reorderableSlots, setCancelled } from "../js/core.js";

const sample = () =>
  normalizeData({
    members: M,
    sessions: generateSessions({ startDate: "2026-11-30", count: 5, members: M }).map((s, i) =>
      i === 1 ? { ...s, paper: { ...s.paper, title: "B paper", pdf: "papers/x-b-1.pdf" } } : s,
    ),
  });
const who = (d) => d.sessions.map((s) => `${s.date.slice(5)}:${s.cancelled ? "X" : s.presenter}`);

test("applyOrder moves presenter together with paper, keeps dates", () => {
  const d = sample();
  const slots = reorderableSlots(d.sessions, "2026-12-01");
  assert.deepEqual(slots, ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
  const out = applyOrder(d, slots, ["2026-12-14", "2026-12-07", "2026-12-21", "2026-12-28"]);
  assert.deepEqual(who(out), ["11-30:A", "12-07:C", "12-14:B", "12-21:A", "12-28:B"]);
  assert.equal(out.sessions[2].paper.title, "B paper");
  assert.equal(out.sessions[2].paper.pdf, "papers/x-b-1.pdf");
  assert.equal(out.sessions[1].paper.title, "");
  assert.throws(() => applyOrder(d, slots, [slots[0], slots[0], slots[2], slots[3]]));
  assert.throws(() => applyOrder(d, ["2026-12-07"], ["2030-01-01"]));
});

test("setCancelled toggles a single session", () => {
  const d = setCancelled(sample(), "2026-12-14", true);
  assert.deepEqual(who(d), ["11-30:A", "12-07:B", "12-14:X", "12-21:A", "12-28:B"]);
  assert.equal(setCancelled(d, "2026-12-14", false).sessions[2].presenter, "C");
});

test("cancelAndShift pushes later presenters back one week", () => {
  const d = cancelAndShift(sample(), "2026-12-07");
  assert.deepEqual(who(d), ["11-30:A", "12-07:X", "12-14:B", "12-21:C", "12-28:A", "01-04:B"]);
  assert.equal(d.sessions[2].paper.title, "B paper");
  assert.equal(d.sessions[1].paper.title, "");
  // already-cancelled weeks are skipped as targets
  const d2 = cancelAndShift(setCancelled(sample(), "2026-12-21", true), "2026-12-14");
  assert.deepEqual(who(normalizeData(d2)), ["11-30:A", "12-07:B", "12-14:X", "12-21:X", "12-28:C", "01-04:B"]);
  assert.equal(cancelAndShift(d, "2026-12-07"), d, "no-op on an already-cancelled week");
});

test("pdfPathFor is unique and passes path validation", () => {
  const p = pdfPathFor("2026-12-07", "Sheikh Muhammad Saiful Islam", "abc");
  assert.equal(p, "papers/2026-12-07-sheikh-muhammad-saiful-islam-abc.pdf");
  assert.equal(safePdfPath(p), p);
});

import { addRecommendation, removeRecommendation, usePaperForSession } from "../js/core.js";

test("recommendations: add (dedupe, newest first), remove, survive normalize", () => {
  const paper = { id: "MED:1", title: "Brain GWAS", authors: "A", journal: "Nat Genet", year: "2026", url: "https://doi.org/1", abstract: "x" };
  let d = addRecommendation(sample(), paper, "Soulnature", "great", "2026-11-29");
  d = addRecommendation(d, { ...paper, id: "MED:2", title: "Other" }, "zx", "", "2026-11-29");
  d = addRecommendation(d, paper, "Soulnature", "still great", "2026-11-30");
  assert.deepEqual(d.recommendations.map((r) => r.id), ["MED:1", "MED:2"]);
  assert.equal(d.recommendations[0].note, "still great");
  const n = normalizeData(JSON.parse(JSON.stringify({ ...d, recommendations: [...d.recommendations, { title: "" }, { title: "Bad", url: "javascript:x" }] })));
  assert.equal(n.recommendations.length, 3);
  assert.equal(n.recommendations[2].url, "");
  assert.deepEqual(removeRecommendation(n, "MED:2").recommendations.map((r) => r.id), ["MED:1", n.recommendations[2].id]);
});

test("usePaperForSession fills paper and drops a stale PDF", () => {
  const d = usePaperForSession(sample(), "2026-12-07", { title: "New paper", journal: "Cell", url: "https://doi.org/2" });
  const s = d.sessions.find((x) => x.date === "2026-12-07");
  assert.equal(s.paper.title, "New paper");
  assert.equal(s.paper.pdf, "", "old B paper PDF no longer applies");
  assert.equal(s.presenter, "B");
  const same = usePaperForSession(sample(), "2026-12-07", { title: "B paper" });
  assert.equal(same.sessions[1].paper.pdf, "papers/x-b-1.pdf");
});
