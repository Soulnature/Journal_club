// Session editor and sign-in dialogs.

import { MAX_PDF_MB } from "./config.js";
import { pdfPathFor, safeUrl, updateSession } from "./core.js";
import { field, h, openDialog, toast } from "./dom.js";
import { formatLongDate, t } from "./i18n.js";

const TOKEN_URL = "https://github.com/settings/tokens/new?scopes=public_repo&description=Journal%20Club%20site";

export function openLoginDialog(onSubmit) {
  const input = h("input", { type: "password", required: true, autocomplete: "off", placeholder: "ghp_…" });
  const error = h("p", { class: "error", hidden: true });
  const submit = h("button", { class: "btn primary", type: "submit" }, t("signIn"));
  const form = h(
    "form",
    { class: "dlg-body" },
    h("p", { class: "steps" }, t("loginSteps")),
    h("p", {}, h("a", { href: TOKEN_URL, target: "_blank", rel: "noopener" }, `${t("createToken")} ↗`)),
    field(t("token"), input),
    error,
    h("div", { class: "actions" }, submit),
  );
  const dlg = openDialog(t("loginTitle"), form);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    submit.disabled = true;
    error.hidden = true;
    try {
      await onSubmit(input.value.trim());
      dlg.close();
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
}

function presenterSelect(members, current) {
  const names = current && !members.includes(current) ? [current, ...members] : members;
  return h(
    "select",
    { name: "presenter" },
    h("option", { value: "" }, "—"),
    names.map((m) => h("option", { value: m, selected: m === current }, m)),
  );
}

function validatePdf(file) {
  if (!file) return null;
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return t("pdfOnly");
  if (file.size > MAX_PDF_MB * 1024 * 1024) return t("pdfTooBig", { mb: MAX_PDF_MB });
  return null;
}

export function openSessionEditor(ctx, session) {
  const p = session.paper;
  const inputs = {
    presenter: presenterSelect(ctx.data.members, session.presenter),
    cancelled: h("input", { type: "checkbox", checked: session.cancelled }),
    title: h("input", { value: p.title, maxlength: 500 }),
    authors: h("input", { value: p.authors, maxlength: 1000, placeholder: "Smith J, Doe A, et al." }),
    journal: h("input", { value: p.journal, maxlength: 300, placeholder: "Nature Genetics" }),
    year: h("input", { value: p.year, maxlength: 10, inputmode: "numeric" }),
    url: h("input", { value: p.url, type: "url", placeholder: "https://doi.org/…" }),
    abstract: h("textarea", { rows: 4, maxlength: 5000 }, p.abstract),
    note: h("input", { value: session.note, maxlength: 500 }),
    pdf: h("input", { type: "file", accept: "application/pdf,.pdf" }),
    removePdf: h("input", { type: "checkbox" }),
  };
  const error = h("p", { class: "error", hidden: true });
  const saveBtn = h("button", { class: "btn primary", type: "submit" }, t("save"));
  const delBtn = h("button", { class: "btn danger", type: "button" }, t("del"));

  const pdfBlock = h(
    "div",
    { class: "pdf-block" },
    p.pdf && h("a", { href: `${p.pdf}?v=${p.pdfVersion}`, target: "_blank", rel: "noopener" }, "View current PDF →"),
    field(p.pdf ? t("replacePdf") : t("uploadPdf"), inputs.pdf, `≤ ${MAX_PDF_MB} MB`),
    p.pdf && h("label", { class: "check" }, inputs.removePdf, t("removePdf")),
  );

  const form = h(
    "form",
    { class: "dlg-body" },
    h("div", { class: "row" }, field(t("presenter"), inputs.presenter), field(t("note"), inputs.note)),
    h("label", { class: "check" }, inputs.cancelled, t("markCancelled")),
    h("hr"),
    field(t("title"), inputs.title),
    field(t("authors"), inputs.authors),
    h("div", { class: "row" }, field(t("journal"), inputs.journal), field(t("year"), inputs.year)),
    field(t("url"), inputs.url),
    field(t("abstract"), inputs.abstract),
    pdfBlock,
    error,
    h("div", { class: "actions" }, delBtn, h("span", { class: "spacer" }), saveBtn),
  );

  const dlg = openDialog(formatLongDate(session.date), form, { wide: true });
  const showError = (msg) => {
    error.textContent = msg;
    error.hidden = !msg;
  };

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const file = inputs.pdf.files[0];
    const pdfErr = validatePdf(file);
    if (pdfErr) return showError(pdfErr);
    const urlRaw = inputs.url.value.trim();
    if (urlRaw && !safeUrl(urlRaw)) return showError(`${t("url")}: https://…`);
    showError("");
    saveBtn.disabled = delBtn.disabled = true;

    const patch = {
      presenter: inputs.presenter.value,
      cancelled: inputs.cancelled.checked,
      note: inputs.note.value.trim(),
      paper: {
        title: inputs.title.value.trim(),
        authors: inputs.authors.value.trim(),
        journal: inputs.journal.value.trim(),
        year: inputs.year.value.trim(),
        url: safeUrl(urlRaw),
        abstract: inputs.abstract.value.trim(),
      },
    };
    const extra = { files: [], deletes: [] };
    try {
      if (file) {
        toast(t("saving"), "info", 0);
        const sha = await ctx.store.uploadPdf(file);
        const path = pdfPathFor(session.date, patch.presenter);
        extra.files.push({ path, sha });
        if (p.pdf && p.pdf !== path) extra.deletes.push(p.pdf);
        patch.paper.pdf = path;
        patch.paper.pdfVersion = Date.now().toString(36);
      } else if (inputs.removePdf.checked && p.pdf) {
        extra.deletes.push(p.pdf);
        patch.paper.pdf = "";
        patch.paper.pdfVersion = "";
      }
      const who = patch.presenter || "TBD";
      const ok = await ctx.save(
        (data) => updateSession(data, session.date, patch),
        `Update ${session.date} (${who})${patch.paper.title ? `: ${patch.paper.title}` : ""}`,
        extra,
      );
      if (ok) dlg.close();
    } catch (e) {
      showError(e.message);
    } finally {
      saveBtn.disabled = delBtn.disabled = false;
    }
  });

  delBtn.addEventListener("click", async () => {
    if (!confirm(t("confirmDelete", { date: session.date }))) return;
    saveBtn.disabled = delBtn.disabled = true;
    const ok = await ctx.save(
      (data) => ({ ...data, sessions: data.sessions.filter((s) => s.date !== session.date) }),
      `Delete session ${session.date}`,
      { deletes: p.pdf ? [p.pdf] : [] },
    );
    if (ok) dlg.close();
    saveBtn.disabled = delBtn.disabled = false;
  });
}
