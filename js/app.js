import { renderAdmin } from "./admin.js";
import { REPO_OVERRIDE } from "./config.js";
import {
  applyOrder,
  cancelAndShift,
  memberNextDates,
  reorderableSlots,
  setCancelled,
  splitByToday,
  todayIn,
  zonedToUtc,
} from "./core.js";
import { openLoginDialog, openSessionEditor } from "./dialogs.js";
import { h, openDialog, toast } from "./dom.js";
import { GitHubClient, describeError, detectRepo } from "./github.js";
import { icon } from "./icons.js";
import { formatLongDate, t } from "./i18n.js";
import { loadRadar, renderRadar, renderRecommendations } from "./radar.js";
import { ICS_PATH, RepoStore, loadPublic } from "./store.js";

const TOKEN_KEY = "jc_token";
const root = document.getElementById("app");

const ctx = {
  data: null,
  store: null,
  user: null,
  repo: REPO_OVERRIDE.owner && REPO_OVERRIDE.repo ? { ...REPO_OVERRIDE } : detectRepo(),
  today: "",
  adminOpen: false,
  timer: null,
  radar: null,
  radarState: null,
  reorder: null, // { slots: [date], order: [sourceDate] } while reordering
  save,
};

function siteUrl() {
  return new URL(".", window.location.href).href;
}

async function signIn(token) {
  if (!ctx.repo) throw new Error(t("noRepo"));
  const client = new GitHubClient({ ...ctx.repo, token });
  let user, repoInfo;
  try {
    [user, repoInfo] = await Promise.all([client.getUser(), client.getRepo()]);
  } catch (e) {
    throw new Error(describeError(e, t));
  }
  if (!repoInfo.permissions?.push) throw new Error(t("readOnly", { repo: `${ctx.repo.owner}/${ctx.repo.repo}` }));
  const store = new RepoStore(client, repoInfo.default_branch, siteUrl());
  ctx.data = await store.load();
  ctx.store = store;
  ctx.user = user;
  localStorage.setItem(TOKEN_KEY, token);
  render();
}

function signOut() {
  localStorage.removeItem(TOKEN_KEY);
  ctx.store = null;
  ctx.user = null;
  ctx.reorder = null;
  render();
}

/** Apply a change and commit. Returns true on success. */
async function save(fn, message, extra) {
  toast(t("saving"), "info", 0);
  try {
    ctx.data = await ctx.store.mutate(fn, message, extra);
    render();
    toast(t("saved"), "success");
    return true;
  } catch (e) {
    toast(describeError(e, t), "error", 8000);
    return false;
  }
}

// ---------- rendering ----------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");

function hue(name) {
  let x = 0;
  for (const ch of name) x = (x * 31 + ch.codePointAt(0)) % 360;
  return x;
}

function initials(name) {
  const parts = name.replace(/[,]/g, " ").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function avatar(name, size = "") {
  return h("span", { class: `avatar ${size}`, style: `--h:${hue(name || "?")}` }, initials(name || "?"));
}

function dateBadge(date) {
  const [, m, d] = date.split("-").map(Number);
  return h("div", { class: "badge" }, h("span", { class: "badge-month" }, MONTHS[m - 1]), h("span", { class: "badge-day" }, pad(d)));
}

function sessionWindow(session) {
  const s = ctx.data.settings;
  return {
    start: zonedToUtc(session.date, s.startTime, s.timezone).getTime(),
    end: zonedToUtc(session.date, s.endTime, s.timezone).getTime(),
  };
}

function paperBlock(session) {
  const p = session.paper;
  if (session.cancelled) return h("p", { class: "tbd" }, t("cancelled"), session.note && ` · ${session.note}`);
  if (!p.title) return h("p", { class: "tbd" }, t("tbd"));
  const meta = [p.authors, [p.journal, p.year].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
  return h(
    "div",
    { class: "paper" },
    h("p", { class: "paper-title" }, p.url ? h("a", { href: p.url, target: "_blank", rel: "noopener" }, p.title) : p.title),
    meta && h("p", { class: "paper-meta" }, meta),
    p.abstract && h("details", { class: "abstract" }, h("summary", {}, t("abstract")), h("p", {}, p.abstract)),
  );
}

function sessionActions(session) {
  const p = session.paper;
  return h(
    "div",
    { class: "session-actions" },
    p.pdf && h("a", { class: "btn small primary", href: `${p.pdf}?v=${p.pdfVersion}`, target: "_blank", rel: "noopener" }, icon("pdf"), "PDF"),
    p.url && h("a", { class: "btn small ghost", href: p.url, target: "_blank", rel: "noopener" }, icon("link"), t("link")),
    ctx.user &&
      h(
        "button",
        { class: "btn small ghost", type: "button", onClick: () => openSessionEditor(ctx, session) },
        icon("edit"),
        p.title ? t("edit") : t("fillIn"),
      ),
    ctx.user && session.date >= ctx.today && moreMenu(session),
  );
}

function moreMenu(session) {
  const item = (label, onClick, cls = "") =>
    h("button", { type: "button", class: `menu-item ${cls}`, onClick: (e) => (e.currentTarget.closest("details").open = false, onClick()) }, label);
  const items = session.cancelled
    ? [item(t("restoreWeek"), () => ctx.save((d) => setCancelled(d, session.date, false), `Restore ${session.date}`))]
    : [
        item(t("skipWeek"), () => ctx.save((d) => setCancelled(d, session.date, true), `Cancel ${session.date}`)),
        item(
          t("skipShift"),
          () => {
            if (!confirm(t("confirmShift", { date: session.date, who: session.presenter || "TBD" }))) return;
            ctx.save((d) => cancelAndShift(d, session.date), `Cancel ${session.date} and shift later sessions`);
          },
          "warn",
        ),
      ];
  return h(
    "details",
    { class: "menu" },
    h("summary", { class: "btn small ghost icon-only", title: t("more"), "aria-label": t("more") }, "⋯"),
    h("div", { class: "menu-pop" }, items),
  );
}

// ---------- reorder mode ----------

function startReorder() {
  const slots = reorderableSlots(ctx.data.sessions, ctx.today);
  ctx.reorder = { slots, order: [...slots] };
  render();
}

function moveItem(from, to) {
  const order = [...ctx.reorder.order];
  if (to < 0 || to >= order.length || from === to) return;
  const [x] = order.splice(from, 1);
  order.splice(to, 0, x);
  ctx.reorder = { ...ctx.reorder, order };
  render();
}

async function saveReorder() {
  const { slots, order } = ctx.reorder;
  const ok = await ctx.save((d) => applyOrder(d, slots, order), "Reorder presenters");
  if (ok) {
    ctx.reorder = null;
    render();
  }
}

function reorderPanel() {
  const byDate = new Map(ctx.data.sessions.map((s) => [s.date, s]));
  const { slots, order } = ctx.reorder;
  let dragFrom = -1;
  const rows = slots.map((slot, i) => {
    const src = byDate.get(order[i]);
    const changed = order[i] !== slot;
    const row = h(
      "li",
      {
        class: `reorder-row${changed ? " changed" : ""}`,
        draggable: "true",
        onDragstart: (e) => {
          dragFrom = i;
          e.dataTransfer.effectAllowed = "move";
          e.currentTarget.classList.add("dragging");
        },
        onDragend: (e) => e.currentTarget.classList.remove("dragging"),
        onDragover: (e) => {
          e.preventDefault();
          e.currentTarget.classList.add("over");
        },
        onDragleave: (e) => e.currentTarget.classList.remove("over"),
        onDrop: (e) => {
          e.preventDefault();
          moveItem(dragFrom, i);
        },
      },
      h("span", { class: "grip", "aria-hidden": "true" }, "⠿"),
      h("span", { class: "slot mono" }, formatLongDate(slot)),
      avatar(src.presenter, "sm"),
      h("div", { class: "reorder-main" }, h("strong", {}, src.presenter || "TBD"), h("span", { class: "muted" }, src.paper.title || t("tbd"))),
      h(
        "span",
        { class: "arrows" },
        h("button", { type: "button", class: "btn small ghost icon-only", title: t("moveUp"), disabled: i === 0, onClick: () => moveItem(i, i - 1) }, "↑"),
        h("button", { type: "button", class: "btn small ghost icon-only", title: t("moveDown"), disabled: i === slots.length - 1, onClick: () => moveItem(i, i + 1) }, "↓"),
      ),
    );
    return row;
  });
  return h(
    "div",
    { class: "reorder" },
    h("p", { class: "muted" }, t("reorderHint")),
    h("ol", { class: "reorder-list" }, rows),
    h(
      "div",
      { class: "actions" },
      h("button", { class: "btn ghost", type: "button", onClick: () => ((ctx.reorder = null), render()) }, t("cancel")),
      h("button", { class: "btn primary", type: "button", onClick: saveReorder }, t("saveOrder")),
    ),
  );
}

function sessionRow(session) {
  return h(
    "article",
    { class: `session${session.cancelled ? " cancelled" : ""}` },
    h("span", { class: "node", "aria-hidden": "true" }),
    dateBadge(session.date),
    h(
      "div",
      { class: "session-main" },
      h(
        "div",
        { class: "session-head" },
        session.presenter && avatar(session.presenter, "sm"),
        h("span", { class: `presenter${session.cancelled && session.presenter ? " struck" : ""}` }, session.presenter || (session.cancelled ? t("noMeeting") : "TBD")),
        h("span", { class: "when mono" }, formatLongDate(session.date)),
        !session.cancelled && session.note && h("span", { class: "note" }, session.note),
      ),
      paperBlock(session),
    ),
    sessionActions(session),
  );
}

function countdownText(start, end, now = Date.now()) {
  if (now >= start && now < end) return { live: true, text: t("liveNow") };
  let ms = Math.max(0, start - now);
  const d = Math.floor(ms / 86400000);
  ms -= d * 86400000;
  const hh = Math.floor(ms / 3600000);
  ms -= hh * 3600000;
  const mm = Math.floor(ms / 60000);
  const ss = Math.floor((ms - mm * 60000) / 1000);
  return { live: false, text: `${d}d ${pad(hh)}h ${pad(mm)}m ${pad(ss)}s` };
}

function hero(next) {
  const s = ctx.data.settings;
  const { start, end } = sessionWindow(next);
  const label = h("span", { class: "count-label mono" });
  const value = h("span", { class: "count-value mono" });
  const tick = () => {
    const c = countdownText(start, end);
    label.textContent = c.live ? "● REC" : t("startsIn");
    value.textContent = c.text;
    value.classList.toggle("live", c.live);
  };
  tick();
  clearInterval(ctx.timer);
  ctx.timer = setInterval(tick, 1000);
  const p = next.paper;
  return h(
    "section",
    { class: "hero" },
    h("div", { class: "hero-top" }, h("span", { class: "eyebrow mono" }, `// ${t("nextSession")}`), h("div", { class: "countdown" }, label, value)),
    h(
      "div",
      { class: "hero-body" },
      h(
        "div",
        { class: "hero-date" },
        h("span", { class: "mono hero-month" }, MONTHS[Number(next.date.slice(5, 7)) - 1]),
        h("span", { class: "hero-day" }, pad(Number(next.date.slice(8)))),
        h("span", { class: "mono hero-time" }, `${s.startTime}–${s.endTime}`),
      ),
      h(
        "div",
        { class: "hero-main" },
        h("div", { class: "hero-presenter" }, avatar(next.presenter, "lg"), h("div", {}, h("span", { class: "mono muted small-caps" }, t("presenter")), h("strong", {}, next.presenter || "TBD"))),
        p.title
          ? h("h3", { class: "hero-title" }, p.url ? h("a", { href: p.url, target: "_blank", rel: "noopener" }, p.title) : p.title)
          : h("h3", { class: "hero-title tbd" }, t("tbd")),
        p.title && h("p", { class: "paper-meta" }, [p.authors, [p.journal, p.year].filter(Boolean).join(" ")].filter(Boolean).join(" · ")),
        p.abstract && h("details", { class: "abstract" }, h("summary", {}, t("abstract")), h("p", {}, p.abstract)),
        sessionActions(next),
      ),
    ),
  );
}

function stats(upcoming) {
  const active = upcoming.filter((s) => !s.cancelled);
  const items = [
    [t("statSessions"), active.length],
    [t("statPresenters"), ctx.data.members.length],
    [t("statPapers"), ctx.data.sessions.filter((s) => s.paper.title).length],
    [t("statPdfs"), ctx.data.sessions.filter((s) => s.paper.pdf).length],
  ];
  return h("section", { class: "stats" }, items.map(([k, v]) => h("div", { class: "stat" }, h("span", { class: "stat-value mono" }, pad(v)), h("span", { class: "stat-label" }, k))));
}

function header() {
  const s = ctx.data.settings;
  return h(
    "header",
    { class: "top" },
    h(
      "div",
      { class: "brand" },
      h("span", { class: "logo mono" }, "JC"),
      h(
        "div",
        {},
        h("h1", {}, s.title),
        h(
          "p",
          { class: "sub mono" },
          h("span", { class: "pulse" }),
          `${t("weekdays")[s.weekday]}s · ${s.startTime}–${s.endTime}`,
          s.location && ` · ${s.location}`,
        ),
      ),
    ),
    h(
      "nav",
      { class: "top-actions" },
      h("button", { class: "btn ghost small", type: "button", onClick: showSubscribe }, icon("calendar"), t("subscribe")),
      ctx.user
        ? h(
            "span",
            { class: "user" },
            h("img", { src: ctx.user.avatar_url, alt: "", width: 26, height: 26 }),
            h("span", { class: "mono" }, ctx.user.login),
            h("button", { class: "btn ghost small icon-only", type: "button", title: t("logout"), onClick: signOut }, icon("logout")),
          )
        : h("button", { class: "btn primary small", type: "button", onClick: () => openLoginDialog(signIn) }, icon("github"), t("login")),
    ),
  );
}

function showSubscribe() {
  const url = new URL(ICS_PATH, siteUrl()).href;
  const input = h("input", { value: url, readonly: true, class: "mono", onFocus: (e) => e.target.select() });
  const copy = h(
    "button",
    {
      class: "btn small primary",
      type: "button",
      onClick: async () => {
        await navigator.clipboard.writeText(url);
        toast(t("copied"), "success", 1500);
      },
    },
    "Copy",
  );
  openDialog(
    t("subscribe"),
    h(
      "div",
      { class: "dlg-body" },
      h("p", {}, t("subscribeHint")),
      h("div", { class: "copy-row" }, input, copy),
      h("p", {}, h("a", { href: url, download: "journal-club.ics" }, `${t("downloadIcs")} (.ics) →`)),
    ),
  );
}

function membersGrid() {
  const next = memberNextDates(ctx.data, ctx.today);
  if (!next.size) return null;
  return h(
    "section",
    {},
    h("h2", { class: "section-title" }, h("span", { class: "mono" }, "02"), t("members")),
    h(
      "ul",
      { class: "people" },
      [...next].map(([name, date]) =>
        h(
          "li",
          { class: "person" },
          avatar(name),
          h("div", {}, h("strong", {}, name), h("span", { class: "mono muted" }, date ? formatLongDate(date) : t("noNext"))),
        ),
      ),
    ),
  );
}

function render() {
  if (!ctx.data) return;
  ctx.today = todayIn(ctx.data.settings.timezone);
  document.title = ctx.data.settings.title;
  const now = Date.now();
  const { upcoming, past } = splitByToday(ctx.data.sessions, ctx.today);
  const next = upcoming.find((s) => !s.cancelled && sessionWindow(s).end > now);
  const rest = upcoming.filter((s) => s !== next);
  if (!next) clearInterval(ctx.timer);

  root.replaceChildren(
    header(),
    h(
      "main",
      {},
      next && hero(next),
      stats(upcoming),
      ctx.user && !ctx.data.members.length && h("p", { class: "error" }, t("emptyMembers")),
      (rest.length > 0 || ctx.reorder) &&
        h(
          "section",
          {},
          h(
            "h2",
            { class: "section-title" },
            h("span", { class: "mono" }, "01"),
            t("upcoming"),
            ctx.user &&
              !ctx.reorder &&
              h("button", { class: "btn small ghost title-btn", type: "button", onClick: startReorder }, "⇅ ", t("reorder")),
          ),
          ctx.reorder ? reorderPanel() : h("div", { class: "timeline" }, rest.map(sessionRow)),
        ),
      membersGrid(),
      renderRecommendations(ctx),
      renderRadar(ctx),
      past.length > 0 &&
        h(
          "details",
          { class: "fold" },
          h("summary", {}, h("span", { class: "mono" }, "05"), `${t("past")}`, h("span", { class: "count mono" }, past.length)),
          h("div", { class: "timeline" }, past.map(sessionRow)),
        ),
      ctx.user && renderAdmin(ctx),
    ),
    h(
      "footer",
      {},
      h("span", { class: "mono" }, `${ctx.data.settings.timezone} · built on GitHub Pages`),
      ctx.repo &&
        h("a", { href: `https://github.com/${ctx.repo.owner}/${ctx.repo.repo}`, target: "_blank", rel: "noopener" }, icon("github"), "Source"),
    ),
  );
}

async function init() {
  root.replaceChildren(h("p", { class: "loading mono" }, t("loading")));
  loadRadar().then((r) => {
    ctx.radar = r;
    render();
  });
  const token = localStorage.getItem(TOKEN_KEY);
  if (token && ctx.repo) {
    try {
      await signIn(token);
      return;
    } catch (e) {
      toast(e.message, "error", 8000);
    }
  }
  try {
    ctx.data = await loadPublic();
    render();
  } catch (e) {
    root.replaceChildren(h("p", { class: "error" }, e.message));
  }
}

init();
