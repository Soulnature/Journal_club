// Regenerate calendar.ics from data/schedule.json (or seed the schedule with --seed).
// Usage: node scripts/build-data.mjs [--seed]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { buildIcs, generateSessions, normalizeData } from "../js/core.js";

const DATA = "data/schedule.json";
const seed = process.argv.includes("--seed");
let data;
if (seed || !existsSync(DATA)) {
  const members = ["Xingzhong Zhao", "Ziqian Xie", "Sheikh Muhammad Saiful Islam", "Si Mi", "Mengmeng Wang"];
  data = normalizeData({
    settings: { title: "Zhi Group Journal Club", weekday: 1, startTime: "13:00", endTime: "14:00", timezone: "America/New_York", location: "" },
    members,
    sessions: generateSessions({ startDate: "2026-11-30", count: members.length * 2, members }),
  });
  writeFileSync(DATA, JSON.stringify(data, null, 2) + "\n");
} else {
  data = normalizeData(JSON.parse(readFileSync(DATA, "utf8")));
}
writeFileSync("calendar.ics", buildIcs(data, "https://soulnature.github.io/Journal_club/"));
console.log(`${data.sessions.length} sessions, ${data.members.length} members`);
