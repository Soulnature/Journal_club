// Pure logic (no DOM, no network) — unit tested in tests/core.test.mjs

const DAY_MS = 86400000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const DEFAULT_SETTINGS = Object.freeze({
  title: "Zhi Group Journal Club",
  weekday: 1, // Monday
  startTime: "13:00",
  endTime: "14:00",
  timezone: "America/New_York",
  location: "",
});

export const EMPTY_PAPER = Object.freeze({
  title: "",
  authors: "",
  journal: "",
  year: "",
  url: "",
  abstract: "",
  pdf: "",
  pdfVersion: "",
});

// ---------- dates ----------

export function parseDate(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatDate(dt) {
  return dt.toISOString().slice(0, 10);
}

export function isValidDate(s) {
  return typeof s === "string" && DATE_RE.test(s) && formatDate(parseDate(s)) === s;
}

export function isValidTime(s) {
  return typeof s === "string" && TIME_RE.test(s);
}

export function addDays(s, n) {
  return formatDate(new Date(parseDate(s).getTime() + n * DAY_MS));
}

export function weekdayOf(s) {
  return parseDate(s).getUTCDay();
}

/** First date >= s (or > s when inclusive=false) falling on `weekday`. */
export function nextWeekday(s, weekday, inclusive = true) {
  let diff = (weekday - weekdayOf(s) + 7) % 7;
  if (diff === 0 && !inclusive) diff = 7;
  return addDays(s, diff);
}

/** Today's date (YYYY-MM-DD) in the given IANA timezone. */
export function todayIn(tz, now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function tzOffsetMs(ts, tz) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ts));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(ts / 1000) * 1000;
}

/** Convert a wall-clock date+time in `tz` to a UTC Date (DST aware). */
export function zonedToUtc(dateStr, timeStr, tz) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const off1 = tzOffsetMs(guess, tz);
  let utc = guess - off1;
  const off2 = tzOffsetMs(utc, tz);
  if (off2 !== off1) utc = guess - off2;
  return new Date(utc);
}

// ---------- data validation ----------

const str = (v, max = 5000) => (typeof v === "string" ? v.slice(0, max) : "");

export function safeUrl(u) {
  if (typeof u !== "string" || !u.trim()) return "";
  try {
    const url = new URL(u.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

export function safePdfPath(p) {
  return typeof p === "string" && /^papers\/[A-Za-z0-9._-]+\.pdf$/.test(p) ? p : "";
}

function normalizePaper(p) {
  const src = p && typeof p === "object" ? p : {};
  return {
    title: str(src.title, 500),
    authors: str(src.authors, 1000),
    journal: str(src.journal, 300),
    year: str(src.year, 10),
    url: safeUrl(src.url),
    abstract: str(src.abstract, 5000),
    pdf: safePdfPath(src.pdf),
    pdfVersion: str(src.pdfVersion, 40),
  };
}

function normalizeRecommendation(r) {
  return {
    id: str(r.id, 120) || str(r.url, 300) || str(r.title, 300),
    title: str(r.title, 500),
    authors: str(r.authors, 1000),
    journal: str(r.journal, 300),
    year: str(r.year, 10),
    url: safeUrl(r.url),
    abstract: str(r.abstract, 5000),
    by: str(r.by, 100),
    note: str(r.note, 500),
    addedAt: isValidDate(r.addedAt) ? r.addedAt : "",
  };
}

function normalizeSession(s) {
  return {
    date: s.date,
    presenter: str(s.presenter, 200),
    cancelled: Boolean(s.cancelled),
    note: str(s.note, 500),
    paper: normalizePaper(s.paper),
  };
}

/** Never trust file contents: coerce raw JSON into a well-formed data object. */
export function normalizeData(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rs = src.settings && typeof src.settings === "object" ? src.settings : {};
  const settings = {
    title: str(rs.title, 200) || DEFAULT_SETTINGS.title,
    weekday: Number.isInteger(rs.weekday) && rs.weekday >= 0 && rs.weekday <= 6 ? rs.weekday : DEFAULT_SETTINGS.weekday,
    startTime: isValidTime(rs.startTime) ? rs.startTime : DEFAULT_SETTINGS.startTime,
    endTime: isValidTime(rs.endTime) ? rs.endTime : DEFAULT_SETTINGS.endTime,
    timezone: str(rs.timezone, 100) || DEFAULT_SETTINGS.timezone,
    location: str(rs.location, 300),
  };
  const members = Array.isArray(src.members)
    ? [...new Set(src.members.map((m) => str(m, 200).trim()).filter(Boolean))]
    : [];
  const recommendations = (Array.isArray(src.recommendations) ? src.recommendations : [])
    .filter((r) => r && typeof r === "object" && str(r.title).trim())
    .slice(0, 200)
    .map(normalizeRecommendation);
  const seen = new Set();
  const sessions = (Array.isArray(src.sessions) ? src.sessions : [])
    .filter((s) => s && isValidDate(s.date) && !seen.has(s.date) && seen.add(s.date))
    .map(normalizeSession);
  return { settings, members, sessions: sortSessions(sessions), recommendations };
}

// ---------- schedule ----------

export function sortSessions(sessions) {
  return [...sessions].sort((a, b) => a.date.localeCompare(b.date));
}

export function emptySession(date, presenter = "") {
  return { date, presenter, cancelled: false, note: "", paper: { ...EMPTY_PAPER } };
}

/** Index in `members` of whoever should present next (after the last scheduled presenter). */
export function nextRotationIndex(sessions, members) {
  if (!members.length) return 0;
  const sorted = sortSessions(sessions).filter((s) => !s.cancelled);
  for (let i = sorted.length - 1; i >= 0; i--) {
    const idx = members.indexOf(sorted[i].presenter);
    if (idx >= 0) return (idx + 1) % members.length;
  }
  return 0;
}

/**
 * Generate `count` new sessions on `weekday` from `startDate`, rotating through members.
 * Dates already taken or listed in skipDates are skipped (not counted).
 */
export function generateSessions({ startDate, count, members, weekday = 1, skipDates = [], existingDates = [], startIndex = 0 }) {
  if (!isValidDate(startDate)) throw new Error("Invalid start date");
  if (!members.length) throw new Error("No members");
  const blocked = new Set([...skipDates, ...existingDates]);
  const out = [];
  let date = nextWeekday(startDate, weekday);
  let idx = startIndex % members.length;
  let guard = 0;
  while (out.length < count && guard++ < 1000) {
    if (!blocked.has(date)) {
      out.push(emptySession(date, members[idx]));
      idx = (idx + 1) % members.length;
    }
    date = addDays(date, 7);
  }
  return out;
}

export function splitByToday(sessions, today) {
  const sorted = sortSessions(sessions);
  return {
    upcoming: sorted.filter((s) => s.date >= today),
    past: sorted.filter((s) => s.date < today).reverse(),
  };
}

/** Map member -> their next non-cancelled session date (>= today), or "" */
export function memberNextDates(data, today) {
  const result = new Map(data.members.map((m) => [m, ""]));
  for (const s of sortSessions(data.sessions)) {
    if (s.cancelled || s.date < today || !result.has(s.presenter)) continue;
    if (!result.get(s.presenter)) result.set(s.presenter, s.date);
  }
  return result;
}

export function updateSession(data, date, patch) {
  return {
    ...data,
    sessions: data.sessions.map((s) =>
      s.date === date ? { ...s, ...patch, paper: { ...s.paper, ...(patch.paper || {}) } } : s,
    ),
  };
}

/** Unique per upload, so a paper (and its PDF) can move between dates without clobbering another file. */
export function pdfPathFor(date, presenter = "", nonce = Date.now().toString(36)) {
  const who = presenter.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `papers/${date}${who ? `-${who}` : ""}-${nonce}.pdf`;
}

// ---------- reorder / cancel ----------

const assignmentOf = (s) => ({ presenter: s.presenter, note: s.note, paper: { ...s.paper } });

/** Upcoming, non-cancelled sessions: the slots that can be reordered. */
export function reorderableSlots(sessions, today) {
  return sortSessions(sessions).filter((s) => s.date >= today && !s.cancelled).map((s) => s.date);
}

/**
 * Move assignments (presenter + paper + note) between dates.
 * The slot at slotDates[i] receives what was at sourceDates[i]. Dates themselves never change.
 */
export function applyOrder(data, slotDates, sourceDates) {
  if (slotDates.length !== sourceDates.length) throw new Error("Order length mismatch");
  const byDate = new Map(data.sessions.map((s) => [s.date, s]));
  if (![...slotDates, ...sourceDates].every((d) => byDate.has(d))) throw new Error("Schedule changed — reload and retry");
  if (new Set(sourceDates).size !== sourceDates.length || [...sourceDates].sort().join() !== [...slotDates].sort().join())
    throw new Error("Order must be a permutation of the slots");
  const incoming = new Map(slotDates.map((d, i) => [d, assignmentOf(byDate.get(sourceDates[i]))]));
  return {
    ...data,
    sessions: data.sessions.map((s) => (incoming.has(s.date) ? { ...s, ...incoming.get(s.date) } : s)),
  };
}

export function setCancelled(data, date, cancelled) {
  return { ...data, sessions: data.sessions.map((s) => (s.date === date ? { ...s, cancelled } : s)) };
}

/**
 * Cancel `date` and push it and every later (non-cancelled) assignment one slot later.
 * The final assignment lands on a new session one week after the last scheduled date.
 */
export function cancelAndShift(data, date) {
  const sorted = sortSessions(data.sessions);
  const slots = sorted.filter((s) => s.date >= date && !s.cancelled);
  if (!slots.length || slots[0].date !== date) return data;
  const last = sorted[sorted.length - 1].date;
  const newDate = nextWeekday(addDays(last, 1), data.settings?.weekday ?? weekdayOf(last));
  const targets = [...slots.slice(1).map((s) => s.date), newDate];
  const incoming = new Map(targets.map((d, i) => [d, assignmentOf(slots[i])]));
  const sessions = sorted.map((s) => {
    if (s.date === date) return { ...s, cancelled: true, presenter: "", note: s.note, paper: { ...EMPTY_PAPER } };
    return incoming.has(s.date) ? { ...s, ...incoming.get(s.date) } : s;
  });
  return { ...data, sessions: [...sessions, { date: newDate, cancelled: false, ...incoming.get(newDate) }] };
}

// ---------- iCalendar ----------

function icsEscape(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function icsFold(line) {
  const chars = [...line];
  const out = [];
  let cur = "";
  let bytes = 0;
  for (const ch of chars) {
    const b = new TextEncoder().encode(ch).length;
    if (bytes + b > 73) {
      out.push(cur);
      cur = " ";
      bytes = 1;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join("\r\n");
}

const icsStamp = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function buildIcs(data, siteUrl = "", now = new Date()) {
  const { settings } = data;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//journal-club//schedule//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${icsEscape(settings.title)}`,
  ];
  for (const s of data.sessions) {
    if (s.cancelled) continue;
    const start = zonedToUtc(s.date, settings.startTime, settings.timezone);
    const end = zonedToUtc(s.date, settings.endTime, settings.timezone);
    const p = s.paper;
    const desc = [
      p.title && `Paper: ${p.title}`,
      p.authors && `Authors: ${p.authors}`,
      p.journal && `${p.journal}${p.year ? ` (${p.year})` : ""}`,
      p.url && p.url,
      siteUrl && `Schedule: ${siteUrl}`,
    ].filter(Boolean).join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:jc-${s.date}@journal-club`,
      `DTSTAMP:${icsStamp(now)}`,
      `DTSTART:${icsStamp(start)}`,
      `DTEND:${icsStamp(end)}`,
      `SUMMARY:${icsEscape(`${settings.title}: ${s.presenter || "TBD"}${p.title ? ` — ${p.title}` : ""}`)}`,
    );
    if (desc) lines.push(`DESCRIPTION:${icsEscape(desc)}`);
    if (settings.location) lines.push(`LOCATION:${icsEscape(settings.location)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(icsFold).join("\r\n") + "\r\n";
}

// ---------- recommendations ----------

/** Fields of a radar/recommended paper that map onto a session's paper. */
export function paperFields(p) {
  return {
    title: str(p.title, 500),
    authors: str(p.authors, 1000),
    journal: str(p.journal, 300),
    year: str(p.year, 10),
    url: safeUrl(p.url),
    abstract: str(p.abstract, 5000),
  };
}

export function addRecommendation(data, paper, by, note, today) {
  const id = paper.id || paper.url || paper.title;
  const rest = (data.recommendations || []).filter((r) => r.id !== id);
  const rec = { ...paperFields(paper), id, by, note, addedAt: today };
  return { ...data, recommendations: [rec, ...rest] };
}

export function removeRecommendation(data, id) {
  return { ...data, recommendations: (data.recommendations || []).filter((r) => r.id !== id) };
}

/** Put a paper on a session, keeping that session's PDF only if it is the same paper. */
export function usePaperForSession(data, date, paper) {
  return {
    ...data,
    sessions: data.sessions.map((s) => {
      if (s.date !== date) return s;
      const fields = paperFields(paper);
      const same = s.paper.title && s.paper.title === fields.title;
      return { ...s, paper: { ...s.paper, ...fields, ...(same ? {} : { pdf: "", pdfVersion: "" }) } };
    }),
  };
}
