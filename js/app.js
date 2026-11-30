import { renderAdmin } from "./admin.js";
import { REPO_OVERRIDE } from "./config.js";
import { memberNextDates, splitByToday, todayIn } from "./core.js";
import { openLoginDialog, openSessionEditor } from "./dialogs.js";
import { h, openDialog, toast } from "./dom.js";
import { GitHubClient, describeError, detectRepo } from "./github.js";
import { formatLongDate, getLang, setLang, t } from "./i18n.js";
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

function dateBadge(date) {
  const [, m, d] = date.split("-").map(Number);
  const month = new Intl.DateTimeFormat(getLang() === "zh" ? "zh-CN" : "en-US", { month: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(2000, m - 1, 1)),
  );
  return h("div", { class: "badge" }, h("span", { class: "badge-month" }, month), h("span", { class: "badge-day" }, d));
}

function paperBlock(session) {
  const p = session.paper;
  if (session.cancelled) return h("p", { class: "muted" }, t("cancelled"), session.note && ` · ${session.note}`);
  if (!p.title) return h("p", { class: "muted tbd" }, t("tbd"));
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
    p.pdf && h("a", { class: "btn small", href: `${p.pdf}?v=${p.pdfVersion}`, target: "_blank", rel: "noopener" }, "📄 PDF"),
    p.url && h("a", { class: "btn small ghost", href: p.url, target: "_blank", rel: "noopener" }, `${t("link")} ↗`),
    ctx.user &&
      h(
        "button",
        { class: "btn small ghost", type: "button", onClick: () => openSessionEditor(ctx, session) },
        p.title ? t("edit") : t("fillIn"),
      ),
  );
}

function sessionRow(session, { highlight = false } = {}) {
  return h(
    "article",
    { class: `session${session.cancelled ? " cancelled" : ""}${highlight ? " highlight" : ""}` },
    dateBadge(session.date),
    h(
      "div",
      { class: "session-main" },
      h(
        "div",
        { class: "session-head" },
        h("span", { class: "presenter" }, session.presenter || "TBD"),
        h("span", { class: "when" }, formatLongDate(session.date)),
        !session.cancelled && session.note && h("span", { class: "note" }, session.note),
      ),
      paperBlock(session),
    ),
    sessionActions(session),
  );
}

function header() {
  const s = ctx.data.settings;
  const when = `${t("weekdays")[s.weekday]} ${s.startTime}–${s.endTime}`;
  return h(
    "header",
    { class: "top" },
    h(
      "div",
      { class: "brand" },
      h("h1", {}, s.title),
      h("p", { class: "sub" }, when, s.location && ` · ${s.location}`),
    ),
    h(
      "div",
      { class: "top-actions" },
      h(
        "button",
        { class: "btn ghost small", type: "button", onClick: () => (setLang(getLang() === "zh" ? "en" : "zh"), render()) },
        getLang() === "zh" ? "EN" : "中文",
      ),
      h("button", { class: "btn ghost small", type: "button", onClick: showSubscribe }, `📅 ${t("subscribe")}`),
      ctx.user
        ? h(
            "span",
            { class: "user" },
            h("img", { src: ctx.user.avatar_url, alt: "", width: 24, height: 24 }),
            ctx.user.login,
            h("button", { class: "btn ghost small", type: "button", onClick: signOut }, t("logout")),
          )
        : h("button", { class: "btn primary small", type: "button", onClick: () => openLoginDialog(signIn) }, t("login")),
    ),
  );
}

function showSubscribe() {
  const url = new URL(ICS_PATH, siteUrl()).href;
  const input = h("input", { value: url, readonly: true, onFocus: (e) => e.target.select() });
  const copy = h(
    "button",
    {
      class: "btn small",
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
      h("p", {}, h("a", { href: url, download: "journal-club.ics" }, `⬇ ${t("downloadIcs")} (.ics)`)),
    ),
  );
}

function membersStrip() {
  const next = memberNextDates(ctx.data, ctx.today);
  if (!next.size) return null;
  return h(
    "section",
    { class: "members" },
    h("h2", {}, t("members")),
    h(
      "ul",
      { class: "chips" },
      [...next].map(([name, date]) =>
        h("li", { class: "chip" }, h("strong", {}, name), h("span", {}, date ? formatLongDate(date) : t("noNext"))),
      ),
    ),
  );
}

function render() {
  if (!ctx.data) return;
  ctx.today = todayIn(ctx.data.settings.timezone);
  document.title = ctx.data.settings.title;
  const { upcoming, past } = splitByToday(ctx.data.sessions, ctx.today);
  const nextIdx = upcoming.findIndex((s) => !s.cancelled);
  const next = upcoming[nextIdx];
  const rest = upcoming.filter((_, i) => i !== nextIdx);

  root.replaceChildren(
    header(),
    h(
      "main",
      {},
      next && h("section", { class: "next" }, h("h2", {}, t("nextSession")), sessionRow(next, { highlight: true })),
      ctx.user && !ctx.data.members.length && h("p", { class: "error" }, t("emptyMembers")),
      rest.length > 0 && h("section", {}, h("h2", {}, t("upcoming")), h("div", { class: "list" }, rest.map((s) => sessionRow(s)))),
      membersStrip(),
      past.length > 0 &&
        h(
          "details",
          { class: "past" },
          h("summary", {}, `${t("past")} (${past.length})`),
          h("div", { class: "list" }, past.map((s) => sessionRow(s))),
        ),
      ctx.user && renderAdmin(ctx),
    ),
    h(
      "footer",
      {},
      ctx.repo &&
        h("a", { href: `https://github.com/${ctx.repo.owner}/${ctx.repo.repo}`, target: "_blank", rel: "noopener" }, "GitHub"),
    ),
  );
}

async function init() {
  setLang(getLang());
  root.replaceChildren(h("p", { class: "loading" }, t("loading")));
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
