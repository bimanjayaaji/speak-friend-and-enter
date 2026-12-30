// Applies the theme and the color chosen in settings. A classic script in the page
// head, so it runs before anything is drawn. Reading extension storage takes a moment,
// so copies in localStorage give the answer at once; without them (first page after an
// update, or in a private session) the page stays blank until the choices are known.
{
  const root = document.documentElement;
  const CHOICES = { theme: ["light", "dark"], color: ["forest", "blue", "bronze", "green"] };
  const names = Object.keys(CHOICES);
  const known = (name, value) => (CHOICES[name].includes(value) ? value : "");
  const copy = (name, value) => {
    try {
      if (value === undefined) return localStorage.getItem(name);
      localStorage.setItem(name, value);
    } catch {
      // Site storage can be switched off in Firefox; only the copy is lost.
    }
    return null;
  };
  const apply = (name, value) => {
    if (known(name, value)) root.dataset[name] = value;
    else delete root.dataset[name];
  };
  const update = (name, value) => {
    apply(name, value);
    copy(name, known(name, value));
  };

  for (const name of names) {
    const early = copy(name);
    if (early === null) root.style.opacity = "0";
    else apply(name, early);
  }

  const changed = new Set(); // choices made while storage is being read are newer than the answer
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const name of names.filter((n) => changes[n])) {
      changed.add(name);
      update(name, changes[name].newValue);
    }
  });
  browser.storage.local
    .get(names)
    .then((stored) => names.filter((n) => !changed.has(n)).forEach((n) => update(n, stored[n])))
    .catch(console.error)
    .finally(() => root.style.removeProperty("opacity"));
}
