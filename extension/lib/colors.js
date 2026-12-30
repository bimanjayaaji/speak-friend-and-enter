// The colors to choose from in settings, for what CSS cannot reach: the toolbar
// icon and the time badge. The rest of each palette is in shared/base.css.
export const COLORS = {
  forest: { icon: "icons/icon.svg", badge: "#2f5d50", ending: "#a3372a" },
  blue: { icon: "icons/icon-blue.svg", badge: "#2f4a7a", ending: "#a3372a" },
  bronze: { icon: "icons/icon-bronze.svg", badge: "#7a4f1d", ending: "#b01c2e" },
  green: { icon: "icons/icon-green.svg", badge: "#27703f", ending: "#a3372a" },
};

/** Nothing chosen, or a name this version does not know, means forest green. */
export const knownColor = (name) => (Object.hasOwn(COLORS, name) ? name : "forest");
