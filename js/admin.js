// "Manage" panel: settings, presenters, schedule generation.

import {
  addDays,
  emptySession,
  generateSessions,
  isValidDate,
  isValidTime,
  nextRotationIndex,
  nextWeekday,
  sortSessions,
} from "./core.js";
import { field, h, toast } from "./dom.js";
import { t } from "./i18n.js";

function defaultStart(data, today) {
  const sorted = sortSessions(data.sessions);
  const last = sorted.length ? sorted[sorted.length - 1].date : "";
  const from = last && last >= today ? addDays(last, 1) : today;
  return nextWeekday(from, data.settings.weekday);
}

function settingsCard(ctx) {
  const s = ctx.data.settings;
  const f = {
    title: h("input", { value: s.title, maxlength: 200, required: true }),
    location: h("input", { value: s.location, maxlength: 300 }),
    weekday: h(
      "select",
      {},
      t("weekdays").map((name, i) => h("option", { value: i, selected: i === s.weekday }, name)),
    ),
    startTime: h("input", { type: "time", value: s.startTime, required: true }),
    endTime: h("input", { type: "time", value: s.endTime, required: true }),
    timezone: h("input", { value: s.timezone, required: true }),
  };
  const form = h(
    "form",
    { class: "card" },
    h("h3", {}, t("settings")),
    field(t("clubTitle"), f.title),
    field(t("location"), f.location),
    h("div", { class: "row" }, field(t("every"), f.weekday), field(t("time"), h("div", { class: "time-range" }, f.startTime, "–", f.endTime))),
    field(t("timezone"), f.timezone, "e.g. America/New_York"),
    h("div", { class: "actions" }, h("button", { class: "btn primary", type: "submit" }, t("save"))),
  );
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    try {
      new Intl.DateTimeFormat("en", { timeZone: f.timezone.value.trim() });
    } catch {
      return toast(`${t("timezone")}: ${f.timezone.value}`, "error");
    }
    if (!isValidTime(f.startTime.value) || !isValidTime(f.endTime.value)) return toast(t("time"), "error");
    const settings = {
      title: f.title.value.trim(),
      location: f.location.value.trim(),
      weekday: Number(f.weekday.value),
      startTime: f.startTime.value,
      endTime: f.endTime.value,
      timezone: f.timezone.value.trim(),
    };
    ctx.save((data) => ({ ...data, settings }), "Update settings");
  });
  return form;
}

function membersCard(ctx) {
  const area = h("textarea", { rows: 7 }, ctx.data.members.join("\n"));
  const form = h(
    "form",
    { class: "card" },
    h("h3", {}, t("members")),
    field(t("membersHint"), area),
    h("div", { class: "actions" }, h("button", { class: "btn primary", type: "submit" }, t("save"))),
  );
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const members = area.value.split("\n").map((m) => m.trim()).filter(Boolean);
    ctx.save((data) => ({ ...data, members }), "Update presenters");
  });
  return form;
}

function generateCard(ctx) {
  const start = h("input", { type: "date", value: defaultStart(ctx.data, ctx.today), required: true });
  const count = h("input", { type: "number", min: 1, max: 104, value: Math.max(ctx.data.members.length, 1), required: true });
  const skip = h("input", { placeholder: "2026-12-28, 2027-01-18" });
  const form = h(
    "form",
    { class: "card" },
    h("h3", {}, t("generate")),
    h("p", { class: "muted" }, t("generateHint")),
    h("div", { class: "row" }, field(t("startFrom"), start), field(t("weeks"), count)),
    field(t("skip"), skip),
    h("div", { class: "actions" }, h("button", { class: "btn primary", type: "submit" }, t("generate"))),
  );
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!ctx.data.members.length) return toast(t("emptyMembers"), "error");
    const skipDates = skip.value.split(/[,\s]+/).filter(Boolean);
    const bad = skipDates.find((d) => !isValidDate(d));
    if (bad || !isValidDate(start.value)) return toast(`${t("skip")}: ${bad || start.value}`, "error");
    let added = 0;
    const ok = await ctx.save((data) => {
      const gen = generateSessions({
        startDate: start.value,
        count: Number(count.value),
        members: data.members,
        weekday: data.settings.weekday,
        skipDates,
        existingDates: data.sessions.map((s) => s.date),
        startIndex: nextRotationIndex(data.sessions, data.members),
      });
      added = gen.length;
      return { ...data, sessions: [...data.sessions, ...gen] };
    }, `Generate ${count.value} sessions from ${start.value}`);
    if (ok) toast(t("generated", { n: added }), "success");
  });
  return form;
}

function addOneCard(ctx) {
  const date = h("input", { type: "date", required: true, value: defaultStart(ctx.data, ctx.today) });
  const who = h("select", {}, h("option", { value: "" }, "—"), ctx.data.members.map((m) => h("option", { value: m }, m)));
  const form = h(
    "form",
    { class: "card" },
    h("h3", {}, t("addOne")),
    h("div", { class: "row" }, field(t("date"), date), field(t("presenter"), who)),
    h("div", { class: "actions" }, h("button", { class: "btn", type: "submit" }, t("add"))),
  );
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    if (!isValidDate(date.value)) return;
    if (ctx.data.sessions.some((s) => s.date === date.value)) return toast(t("dateExists"), "error");
    ctx.save(
      (data) =>
        data.sessions.some((s) => s.date === date.value)
          ? data
          : { ...data, sessions: [...data.sessions, emptySession(date.value, who.value)] },
      `Add session ${date.value}`,
    );
  });
  return form;
}

export function renderAdmin(ctx) {
  return h(
    "details",
    { class: "admin", open: ctx.adminOpen, onToggle: (e) => (ctx.adminOpen = e.currentTarget.open) },
    h("summary", {}, h("span", { class: "mono" }, "04"), t("admin")),
    h("div", { class: "admin-grid" }, membersCard(ctx), generateCard(ctx), addOneCard(ctx), settingsCard(ctx)),
  );
}
