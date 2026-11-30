// "Paper Radar" (auto-fetched recent imaging-genetics papers) and member recommendations.

import { addRecommendation, removeRecommendation, safeUrl, usePaperForSession } from "./core.js";
import { field, h, openDialog } from "./dom.js";
import { icon } from "./icons.js";
import { formatLongDate, t } from "./i18n.js";

const PAGE = 12;
const FILTERS = [
  ["all", "All"],
  ["star", "★ High-impact"],
  ["journal", "Peer-reviewed"],
  ["preprint", "Preprints"],
];

export async function loadRadar() {
  try {
    const res = await fetch(`data/radar.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    const raw = await res.json();
    const papers = (Array.isArray(raw.papers) ? raw.papers : [])
      .filter((p) => p && typeof p.title === "string" && p.title)
      .map((p) => ({
        id: String(p.id || p.url || p.title),
        title: String(p.title),
        authors: String(p.authors || ""),
        journal: String(p.journal || ""),
        year: String(p.year || ""),
        date: /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : "",
        url: safeUrl(p.url),
        abstract: String(p.abstract || ""),
        preprint: Boolean(p.preprint),
        highImpact: Boolean(p.highImpact),
      }));
    return { updated: String(raw.updated || ""), source: String(raw.source || ""), papers };
  } catch {
    return null;
  }
}

function sourceTag(p) {
  return h(
    "span",
    { class: `tag ${p.preprint ? "pre" : p.highImpact ? "star" : ""}` },
    p.highImpact ? "★ " : "",
    p.preprint ? `Preprint · ${p.journal}` : p.journal,
  );
}

function paperCard(ctx, p, { recommendation } = {}) {
  return h(
    "article",
    { class: "radar-card" },
    h(
      "div",
      { class: "radar-meta" },
      sourceTag(p),
      h("span", { class: "mono muted" }, recommendation ? formatLongDate(recommendation.addedAt || ctx.today) : p.date && formatLongDate(p.date)),
    ),
    h("h3", { class: "radar-title" }, p.url ? h("a", { href: p.url, target: "_blank", rel: "noopener" }, p.title) : p.title),
    p.authors && h("p", { class: "paper-meta" }, p.authors),
    recommendation &&
      h(
        "p",
        { class: "rec-by" },
        h("span", { class: "mono" }, `@${recommendation.by || "member"}`),
        recommendation.note ? ` — “${recommendation.note}”` : " recommends this",
      ),
    p.abstract && h("details", { class: "abstract" }, h("summary", {}, t("abstract")), h("p", {}, p.abstract)),
    h(
      "div",
      { class: "radar-actions" },
      p.url && h("a", { class: "btn small ghost", href: p.url, target: "_blank", rel: "noopener" }, icon("link"), "Read"),
      ctx.user && !recommendation && h("button", { class: "btn small ghost", type: "button", onClick: () => openRecommend(ctx, p) }, "♥ Recommend"),
      ctx.user && h("button", { class: "btn small primary", type: "button", onClick: () => openUseForSession(ctx, p) }, icon("calendar"), "Present this"),
      ctx.user &&
        recommendation &&
        h(
          "button",
          {
            class: "btn small ghost icon-only",
            type: "button",
            title: "Remove recommendation",
            onClick: () => confirm(`Remove “${p.title}” from recommendations?`) && ctx.save((d) => removeRecommendation(d, recommendation.id), "Remove recommendation"),
          },
          "×",
        ),
    ),
  );
}

function openRecommend(ctx, p) {
  const note = h("input", { maxlength: 300, placeholder: "e.g. Great example of cross-ancestry PRS for IDPs" });
  const form = h(
    "form",
    { class: "dlg-body" },
    h("p", { class: "radar-title" }, p.title),
    field("Why should people read it? (optional)", note),
    h("div", { class: "actions" }, h("button", { class: "btn primary", type: "submit" }, "♥ Recommend")),
  );
  const dlg = openDialog("Recommend to the group", form);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const ok = await ctx.save(
      (d) => addRecommendation(d, p, ctx.user.login, note.value.trim(), ctx.today),
      `Recommend: ${p.title.slice(0, 80)}`,
    );
    if (ok) dlg.close();
  });
}

function openUseForSession(ctx, p) {
  const upcoming = ctx.data.sessions.filter((s) => s.date >= ctx.today && !s.cancelled);
  if (!upcoming.length) return alert("No upcoming sessions.");
  const preferred = upcoming.find((s) => !s.paper.title) || upcoming[0];
  const select = h(
    "select",
    {},
    upcoming.map((s) =>
      h(
        "option",
        { value: s.date, selected: s === preferred },
        `${formatLongDate(s.date)} — ${s.presenter || "TBD"}${s.paper.title ? " (has a paper)" : ""}`,
      ),
    ),
  );
  const warn = h("p", { class: "error", hidden: true }, "This will replace the paper already chosen for that session.");
  const sync = () => (warn.hidden = !upcoming.find((s) => s.date === select.value)?.paper.title);
  select.addEventListener("change", sync);
  sync();
  const form = h(
    "form",
    { class: "dlg-body" },
    h("p", { class: "radar-title" }, p.title),
    field("Session", select),
    warn,
    h("p", { class: "muted" }, "You can upload the PDF afterwards with Edit on that session."),
    h("div", { class: "actions" }, h("button", { class: "btn primary", type: "submit" }, "Use for this session")),
  );
  const dlg = openDialog("Present this paper", form);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const date = select.value;
    const ok = await ctx.save((d) => usePaperForSession(d, date, p), `Set paper for ${date}: ${p.title.slice(0, 80)}`);
    if (ok) dlg.close();
  });
}

export function renderRecommendations(ctx) {
  const recs = ctx.data.recommendations || [];
  if (!recs.length) return null;
  return h(
    "section",
    {},
    h("h2", { class: "section-title" }, h("span", { class: "mono" }, "03"), "Recommended by members"),
    h("div", { class: "radar-grid" }, recs.map((r) => paperCard(ctx, r, { recommendation: r }))),
  );
}

export function renderRadar(ctx) {
  const radar = ctx.radar;
  if (!radar?.papers.length) return null;
  const state = (ctx.radarState ||= { kind: "all", q: "", limit: PAGE });
  const list = h("div", { class: "radar-grid" });
  const more = h("button", { class: "btn ghost", type: "button" }, "Show more");
  const count = h("span", { class: "mono muted" });

  const matches = () => {
    const q = state.q.toLowerCase();
    return radar.papers.filter((p) => {
      if (state.kind === "star" && !p.highImpact) return false;
      if (state.kind === "journal" && p.preprint) return false;
      if (state.kind === "preprint" && !p.preprint) return false;
      return !q || `${p.title} ${p.authors} ${p.journal} ${p.abstract}`.toLowerCase().includes(q);
    });
  };
  const paint = () => {
    const all = matches();
    list.replaceChildren(...all.slice(0, state.limit).map((p) => paperCard(ctx, p)));
    if (!all.length) list.append(h("p", { class: "muted" }, "No papers match."));
    more.hidden = all.length <= state.limit;
    count.textContent = `${Math.min(all.length, state.limit)} / ${all.length}`;
    chips.forEach((c) => c.classList.toggle("active", c.dataset.kind === state.kind));
  };
  const chips = FILTERS.map(([kind, label]) =>
    h(
      "button",
      { type: "button", class: "chip-btn", "data-kind": kind, onClick: () => ((state.kind = kind), (state.limit = PAGE), paint()) },
      label,
    ),
  );
  const search = h("input", {
    type: "search",
    placeholder: "Filter: GWAS, white matter, UK Biobank…",
    value: state.q,
    onInput: (e) => ((state.q = e.target.value), (state.limit = PAGE), paint()),
  });
  more.addEventListener("click", () => ((state.limit += PAGE), paint()));
  paint();

  const updated = radar.updated ? new Date(radar.updated) : null;
  return h(
    "section",
    { class: "radar" },
    h("h2", { class: "section-title" }, h("span", { class: "mono" }, "04"), "Paper Radar", h("span", { class: "radar-live mono" }, h("span", { class: "pulse" }), "imaging genetics")),
    h(
      "p",
      { class: "muted radar-sub" },
      `Latest papers on brain imaging × genetics, auto-collected weekly from ${radar.source || "Europe PMC"}`,
      updated && !isNaN(updated) ? ` · updated ${updated.toISOString().slice(0, 10)}` : "",
      ". Pick one to present, or recommend it to the group.",
    ),
    h("div", { class: "radar-tools" }, h("div", { class: "chips-row" }, chips), search, count),
    list,
    h("div", { class: "radar-more" }, more),
  );
}
