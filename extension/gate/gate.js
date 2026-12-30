import { compare } from "../lib/text.js";
import { isValidMinutes, PRESET_MINUTES } from "../lib/time.js";
import { $, ask, el, onChanged } from "../shared/ui.js";

const url = new URLSearchParams(location.search).get("url") ?? "";
const typed = $("#typed");
const custom = $("#custom");
let siteName = "";
let challenge = null;
let target = "";
let blocks = []; // { node, start, end } of each quote inside `target`

const show = (id) => {
  for (const section of ["typing", "picker", "running"]) $(`#${section}`).hidden = section !== id;
};
const notice = (text) => {
  $("#notice").textContent = text;
  $("#notice").hidden = !text;
  $("#status").hidden = Boolean(text); // they share one place, so the page keeps its height
};

async function open() {
  const reply = await ask("gate:open", { url });
  if (!reply.site) {
    $("#title").textContent = "There is no gate here";
    $("#lead").textContent = "This page was opened without an address of a gated site. You can close it.";
    return show(null);
  }
  siteName = reply.site.name;
  document.title = `${siteName} – Speak Friend and Enter`;

  if (reply.running) {
    challenge = null;
    $("#title").textContent = `${siteName} is open`;
    $("#lead").textContent = "A pass is running.";
    $("#go").textContent = `Continue to ${siteName}`;
    show("running");
    return $("#go").focus();
  }

  $("#title").textContent = `Before you open ${siteName}`;
  $("#lead").textContent = reply.passesToday
    ? `${reply.passesToday} ${reply.passesToday === 1 ? "pass" : "passes"} taken today. Each one makes the next quote longer.`
    : "This would be your first pass today.";

  if (reply.challenge.verified) return showPicker();
  const isNew = reply.challenge.id !== challenge?.id;
  if (!isNew) return undefined;
  const interrupted = challenge && typed.value;
  challenge = reply.challenge;
  notice(interrupted ? "The quote changed while you were typing. Please type this one." : "");
  renderQuote(challenge.parts);
  typed.value = "";
  update();
  show("typing");
  return typed.focus();
}

function renderQuote(parts) {
  target = parts.map((p) => p.text).join(" ");
  let at = 0;
  blocks = [];
  $("#quote").replaceChildren(
    ...parts.map(({ text, source }) => {
      const node = el("blockquote");
      blocks.push({ node, start: at, end: at + text.length });
      at += text.length + 1;
      return el("figure", {}, node, el("figcaption", {}, source || "From your own quotes"));
    }),
  );
}

/** Colours the quote: typed, mistaken and still to come. */
function paint({ doneTo, error, complete }) {
  const wrongFrom = error?.start ?? doneTo;
  const cuts = [
    ["done", 0, Math.min(doneTo, wrongFrom)],
    ["wrong", wrongFrom, error?.end ?? wrongFrom],
    ["next", error?.end ?? doneTo, target.length],
  ];
  for (const { node, start, end } of blocks) {
    node.replaceChildren(
      ...cuts.flatMap(([name, from, to]) => {
        const text = target.slice(Math.max(from, start), Math.min(to, end));
        const startsHere = from >= start && from < end;
        if (Math.max(from, start) >= Math.min(to, end)) return [];
        return el("span", { className: name === "next" && (error || complete || !startsHere) ? "" : name }, text);
      }),
    );
  }
}

/** Keeps a message short enough for the space reserved for it. */
const clip = (word) => (word.length > 24 ? `${word.slice(0, 23)}…` : word);

function update() {
  const result = compare(target, typed.value);
  paint(result);
  const status = $("#status");
  $("#progress").value = result.total ? result.matched / result.total : 0;
  $("#continue").classList.toggle("ready", result.complete);
  status.className = result.complete ? "ok" : result.error ? "error" : "";
  if (result.complete) status.textContent = "All words match. Press Enter to continue.";
  else if (result.error?.kind === "extra") status.textContent = `There is more here than in the quote: “${clip(result.error.typed)}”.`;
  else if (result.error) {
    status.textContent = `Word ${result.error.word} should be “${clip(result.error.expected)}”` + (result.error.typed ? `, not “${clip(result.error.typed)}”.` : ".");
  } else status.textContent = "";
  typed.style.height = "auto";
  typed.style.height = `${typed.scrollHeight + 2}px`;
  return result;
}

function showPicker() {
  challenge = null;
  $("#title").textContent = `The gate to ${siteName} is open`;
  $("#lead").textContent = "The time starts when you go in.";
  show("picker");
  labelEnter();
  $("#presets input").focus();
}

const chosenMinutes = () => {
  const choice = $('input[name="minutes"]:checked').value;
  return Number(choice === "custom" ? custom.value : choice);
};
function labelEnter() {
  const minutes = chosenMinutes();
  $("#picker-error").textContent = "";
  $("#enter").textContent = isValidMinutes(minutes)
    ? `Open ${siteName} for ${minutes} ${minutes === 1 ? "minute" : "minutes"}`
    : `Open ${siteName}`;
}

// ---- typing

typed.addEventListener("input", () => {
  notice("");
  update();
});
for (const type of ["paste", "drop"]) {
  typed.addEventListener(type, (event) => {
    event.preventDefault();
    notice("Pasting is off here. The quote opens the gate only when you type it.");
  });
}
typed.addEventListener("beforeinput", (event) => {
  if (/^insertFrom(Paste|Drop|Yank)/.test(event.inputType)) event.preventDefault();
});
typed.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.isComposing) return;
  event.preventDefault();
  $("#typing").requestSubmit();
});

$("#typing").addEventListener("submit", async (event) => {
  event.preventDefault();
  const result = update();
  if (!result.complete) {
    if (!result.error) {
      $("#status").className = "error";
      $("#status").textContent = typed.value ? "Not finished yet. Keep typing." : "Type the quote first.";
    }
    return typed.focus();
  }
  try {
    const reply = await ask("gate:submit", { url, challengeId: challenge.id, typed: typed.value });
    if (reply.ok) showPicker();
    else await open();
  } catch (error) {
    notice(error.message);
  }
  return undefined;
});

$("#swap").addEventListener("click", async () => {
  const before = typed.value;
  try {
    typed.value = "";
    await ask("gate:swap", { url });
    await open();
  } catch (error) {
    typed.value = before;
    update();
    notice(error.message);
  }
});

// ---- time picker

$("#presets").append(
  ...PRESET_MINUTES.map((m, i) => el("label", {}, el("input", { type: "radio", name: "minutes", value: m, defaultChecked: i === 0 }), `${m} minutes`)),
);
$("#picker").addEventListener("change", labelEnter);
custom.addEventListener("focus", () => {
  $("#custom-choice").checked = true;
  labelEnter();
});
custom.addEventListener("input", labelEnter);
$("#custom-choice").addEventListener("click", () => custom.focus());

$("#picker").addEventListener("submit", async (event) => {
  event.preventDefault();
  const minutes = chosenMinutes();
  if (!isValidMinutes(minutes)) {
    $("#picker-error").textContent = "Choose a whole number of minutes from 1 to 60.";
    return custom.focus();
  }
  try {
    leave((await ask("gate:start", { url, minutes })).url);
  } catch (error) {
    await open();
    notice(error.message);
  }
  return undefined;
});

// ---- leaving

/** `address` comes from the background script, which has checked that it lies on a gated site. */
const leave = (address) => location.replace(address);

$("#go").addEventListener("click", async () => {
  const reply = await ask("gate:open", { url });
  if (reply.running) leave(reply.url);
  else open();
});

for (const button of document.querySelectorAll(".leave")) {
  button.addEventListener("click", async () => {
    const tab = await browser.tabs.getCurrent();
    const siblings = await browser.tabs.query({ windowId: tab.windowId });
    if (siblings.length === 1) await browser.tabs.create({}); // keep the window open
    await browser.tabs.remove(tab.id);
  });
}

$("#picker").noValidate = true;
// The page must be reachable from web addresses for the redirect to work, but never inside another page.
if (window === window.top) {
  onChanged(open);
  open();
}
