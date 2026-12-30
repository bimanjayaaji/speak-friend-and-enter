// Applies the theme chosen in settings. A classic script in the page head, so it
// runs before anything is drawn. Reading extension storage takes a moment, so a
// copy in localStorage gives the answer at once; without a copy (first page
// after an update, or in a private session) the page stays blank until it is known.
{
  const root = document.documentElement;
  const known = (value) => (value === "light" || value === "dark" ? value : "");
  const copy = (value) => {
    try {
      if (value === undefined) return localStorage.getItem("theme");
      localStorage.setItem("theme", value);
    } catch {
      // Site storage can be switched off in Firefox; only the copy is lost.
    }
    return null;
  };
  const apply = (value) => {
    if (known(value)) root.dataset.theme = value;
    else delete root.dataset.theme;
  };
  const update = (value) => {
    apply(value);
    copy(known(value));
  };

  const early = copy();
  if (early === null) root.style.opacity = "0";
  else apply(early);

  let changed = false; // a choice made while storage is being read is newer than the answer
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.theme) return;
    changed = true;
    update(changes.theme.newValue);
  });
  browser.storage.local
    .get("theme")
    .then(({ theme }) => changed || update(theme))
    .catch(console.error)
    .finally(() => root.style.removeProperty("opacity"));
}
