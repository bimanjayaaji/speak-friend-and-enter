import { knownColor } from "../lib/colors.js";
import { EXAMPLE } from "../lib/library.js";
import { parseDomain, patternsFor } from "../lib/urls.js";
import { $, ask, el, onChanged } from "../shared/ui.js";

const siteForm = $("#site-form");
const quoteForm = $("#quote-form");
let state = { sites: [], quotes: [], works: [] };

const button = (label, onClick, props = {}) => {
  const node = el("button", { type: "button", className: "quiet", ...props }, label);
  node.addEventListener("click", onClick);
  return node;
};
const list = (text) => text.split(",").map((s) => s.trim()).filter(Boolean);

async function refresh() {
  state = await ask("options:state");
  renderSites();
  renderQuotes();
  $("#private").hidden = state.privateWindows;
  renderBooks();
}

function report(...content) {
  $("#report").replaceChildren(...content);
}

// ---- sites

function renderSites() {
  $("#sites").replaceChildren(
    ...state.sites.map((site) => {
      const body = el("div", { className: "body" }, el("p", {}, site.name), el("p", { className: "soft" }, site.domains.join(", ")));
      const row = el("li", {}, body);
      if (!site.access) {
        body.append(el("p", { className: "error" }, "Not gated: Firefox has not allowed access to this site."));
        row.append(button("Allow access", () => browser.permissions.request({ origins: patternsFor(site.domains) }).then(refresh), { className: "primary" }));
      }
      row.append(
        button("Edit", () => openSiteForm(site), { ariaLabel: `Edit ${site.name}` }),
        button("Remove", async () => {
          if (!confirm(`Stop gating ${site.name}?`)) return;
          await ask("sites:remove", { id: site.id });
          await refresh();
        }, { ariaLabel: `Remove ${site.name}` }),
      );
      return row;
    }),
  );
}

function openSiteForm(site = null) {
  siteForm.reset();
  siteForm.hidden = false;
  siteForm.dataset.id = site?.id ?? "";
  $("#site-form-title").textContent = site ? `Edit ${site.name}` : "Add a site";
  siteForm.elements.name.value = site?.name ?? "";
  siteForm.elements.domains.value = site?.domains.join(", ") ?? "";
  $(".error", siteForm).textContent = "";
  siteForm.elements.name.focus();
}

$("#add-site").addEventListener("click", () => openSiteForm());
siteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const error = $(".error", siteForm);
  const domains = list(siteForm.elements.domains.value).map(parseDomain);
  if (!domains.length || domains.includes(null)) {
    error.textContent = "Enter a web address such as reddit.com.";
    return;
  }
  try {
    // Must be the first thing awaited: Firefox only shows its question right after a click.
    if (!(await browser.permissions.request({ origins: patternsFor(domains) }))) {
      error.textContent = "Not saved. Without access Speak Friend and Enter cannot gate this site.";
      return;
    }
    await ask("sites:save", { site: { id: siteForm.dataset.id || null, name: siteForm.elements.name.value, domains } });
    siteForm.hidden = true;
    await refresh();
  } catch (e) {
    error.textContent = e.message;
  }
});

// ---- starter pack

const allBooks = $("#all-books");
const removeAll = $("#remove-books");
const restore = $("#restore-books");
const bookPart = (key, part) => document.getElementById(`${part}-${key}`);

async function changeBooks(type, data) {
  let problem = "";
  try {
    await ask(type, data);
  } catch (e) {
    problem = e.message;
  }
  await refresh();
  if (problem) showBooksNote(problem);
}

/** Moves the keyboard focus to the first of these that can take it. */
const focusOn = (...nodes) => [...nodes, $("#starter-title")].find((n) => n && !n.disabled && n.checkVisibility()).focus();

const setBook = (key, on) => changeBooks("books:set", { key, on });
allBooks.addEventListener("change", () => setBook(null, allBooks.checked));

/** After a removal the focus goes to the next book's button, or the one before. */
async function removeBook(key) {
  const listed = state.works.filter((w) => !w.removed).map((w) => w.key);
  const at = listed.indexOf(key);
  await changeBooks("books:remove", { key });
  focusOn(...[key, ...listed.slice(at + 1), ...listed.slice(0, at).reverse()].map((k) => bookPart(k, "remove")), restore);
}
removeAll.addEventListener("click", async () => {
  await changeBooks("books:remove", { key: null });
  focusOn(restore);
});
restore.addEventListener("click", async () => {
  await changeBooks("books:restore");
  focusOn(removeAll, allBooks);
});

function showBooksNote(text) {
  $("#books-note").textContent = text;
  $("#books-note").hidden = !text;
}

/** The rows are built once and then only updated, so a switch keeps the keyboard focus. */
function buildBooks() {
  $("#works").replaceChildren(
    ...state.works.map((w) => {
      const id = `book-${w.key}`;
      const title = [w.author, w.title].filter(Boolean).join(", ");
      const input = el("input", { type: "checkbox", className: "switch", id, value: w.key });
      const remove = button("Remove", () => removeBook(w.key), { id: `remove-${w.key}`, ariaLabel: `Remove ${title}` });
      const why = el("p", { id: `why-${w.key}`, hidden: true }, "This is the last book the gate can use. Add a quote of your own before turning it off or removing it.");
      input.setAttribute("role", "switch");
      for (const control of [input, remove]) control.setAttribute("aria-describedby", why.id);
      input.addEventListener("change", () => setBook(w.key, input.checked));
      return el("li", {}, input, el("div", { className: "body" },
        el("label", { htmlFor: id }, title),
        el("p", { className: "soft" }, `${w.edition}. ${w.count} passages.`),
        why),
        el("div", { className: "book-actions" },
          el("a", { href: w.url, target: "_blank", rel: "noopener noreferrer", ariaLabel: `Source of ${title}` }, "Source"),
          remove));
    }),
  );
}

function renderBooks() {
  if (!$("#works").children.length) buildBooks();
  const listed = state.works.filter((w) => !w.removed);
  const on = listed.filter((w) => w.on).length;
  const noOwn = state.quotes.length === 0;
  for (const { key, on: isOn, removed } of state.works) {
    const isLast = noOwn && isOn && on === 1;
    bookPart(key, "book").closest("li").hidden = removed;
    bookPart(key, "book").checked = isOn;
    bookPart(key, "book").disabled = isLast;
    bookPart(key, "remove").disabled = isLast || (noOwn && on === 0);
    bookPart(key, "why").hidden = !isLast;
  }
  allBooks.checked = on === listed.length;
  allBooks.indeterminate = on > 0 && on < listed.length;
  allBooks.disabled = noOwn && allBooks.checked;
  removeAll.disabled = noOwn;

  $("#books").hidden = !listed.length;
  $("#no-books").hidden = listed.length > 0;
  $("#no-books").textContent = noOwn
    ? "You removed all books and have no quotes of your own, so for now the gate uses the whole starter pack."
    : "You removed all books. The gate uses only your own quotes.";
  restore.hidden = listed.length === state.works.length;

  if (noOwn && on === 0) showBooksNote("No book is on and you have no quotes of your own. So that there is something to type, the gate uses the whole starter pack until you add a quote or turn a book on. Until then no book can be removed.");
  else if (noOwn) showBooksNote("To turn off or remove all books, add a quote of your own first. The gate always needs something to show.");
  else if (on === 0) showBooksNote("The gate shows only your own quotes. With few of them it joins several, or uses the longest there is.");
  else showBooksNote("");
}

// ---- appearance

const systemDark = matchMedia("(prefers-color-scheme: dark)");

async function renderAppearance() {
  const { theme, color } = await browser.storage.local.get(["theme", "color"]);
  $("#theme-note").hidden = Boolean(theme);
  $(`#themes [value="${theme ?? (systemDark.matches ? "dark" : "light")}"]`).checked = true;
  $(`#colors [value="${knownColor(color)}"]`).checked = true;
}
// "click" and not "change": choosing the option that already matches Firefox must count too.
for (const input of document.querySelectorAll("#themes input, #colors input")) {
  input.addEventListener("click", () => browser.storage.local.set({ [input.name]: input.value }));
}
systemDark.addEventListener("change", renderAppearance);
browser.storage.onChanged.addListener((changes) => (changes.theme || changes.color) && renderAppearance());
renderAppearance();

// ---- quotes

function renderQuotes() {
  const filter = $("#filter").value.trim().toLowerCase();
  const shown = state.quotes.filter((q) => [q.text, q.source, ...q.tags].some((s) => s.toLowerCase().includes(filter)));
  $("#filter-label").hidden = state.quotes.length < 6;
  $("#quotes").replaceChildren(
    ...shown.map((quote) => {
      const name = quote.text.slice(0, 40);
      return el("li", {},
        el("div", { className: "body" },
          el("p", { className: "quote-text" }, quote.text),
          el("p", { className: "soft" }, quote.source || "No source"),
          ...quote.tags.map((t) => el("span", { className: "tag" }, t))),
        button("Edit", () => openQuoteForm(quote), { ariaLabel: `Edit quote: ${name}` }),
        button("Delete", async () => {
          if (!confirm(`Delete this quote?\n\n${quote.text.slice(0, 200)}`)) return;
          await ask("quotes:remove", { id: quote.id });
          await refresh();
        }, { ariaLabel: `Delete quote: ${name}` }));
    }),
  );
  if (!shown.length) $("#quotes").append(el("li", { className: "soft" }, state.quotes.length ? "No quote matches." : "You have not added a quote yet."));
}

function openQuoteForm(quote = null) {
  quoteForm.reset();
  quoteForm.hidden = false;
  quoteForm.dataset.id = quote?.id ?? "";
  $("#quote-form-title").textContent = quote ? "Edit quote" : "Add a quote";
  quoteForm.elements.text.value = quote?.text ?? "";
  quoteForm.elements.source.value = quote?.source ?? "";
  quoteForm.elements.tags.value = quote?.tags.join(", ") ?? "";
  $(".error", quoteForm).textContent = "";
  quoteForm.scrollIntoView({ block: "nearest" });
  quoteForm.elements.text.focus();
}

$("#add-quote").addEventListener("click", () => openQuoteForm());
$("#filter").addEventListener("input", renderQuotes);
quoteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const { text, source, tags } = quoteForm.elements;
  try {
    await ask("quotes:save", { quote: { id: quoteForm.dataset.id || null, text: text.value, source: source.value, tags: list(tags.value) } });
    quoteForm.hidden = true;
    report();
    await refresh();
  } catch (e) {
    $(".error", quoteForm).textContent = e.message;
  }
});

for (const form of [siteForm, quoteForm]) $(".cancel", form).addEventListener("click", () => (form.hidden = true));

$("#import").addEventListener("click", () => $("#file").click());
$("#file").addEventListener("change", async ({ target }) => {
  const [file] = target.files;
  if (!file) return;
  try {
    const { added, duplicates, invalid } = await ask("quotes:import", { json: await file.text() });
    report(
      el("p", {}, `Added ${added}. Skipped ${duplicates} you already had and ${invalid.length} that could not be read.`),
      el("ul", {}, ...invalid.slice(0, 10).map((reason) => el("li", {}, reason))),
    );
    await refresh();
  } catch (e) {
    $("#import-help").open = true;
    report(el("p", { className: "error" }, `Nothing was imported. ${e.message}`), el("p", {}, "The help below shows what the file should look like."));
  }
  target.value = "";
});

function download(name, json) {
  const href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  el("a", { href, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
$("#export").addEventListener("click", async () => download("speak-friend-and-enter-quotes.json", await ask("quotes:export")));
$("#download-example").addEventListener("click", () => download("example-quotes.json", EXAMPLE));
$("#example").textContent = EXAMPLE.trim();

onChanged(refresh);
refresh();
