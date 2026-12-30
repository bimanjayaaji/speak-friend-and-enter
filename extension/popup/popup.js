import { clockText, elapsed } from "../lib/time.js";
import { $, ask, el, onChanged } from "../shared/ui.js";

let running = [];
const timeOfDay = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

async function refresh() {
  const state = await ask("popup:state");
  running = state.running;
  $("#access").hidden = !state.missingAccess;
  $("#empty").hidden = running.length > 0;
  $("#empty").textContent = state.current ? `No pass is running. ${state.current} is behind the gate.` : "No pass is running.";
  $("#count").textContent = `Passes today: ${state.passesToday}`;
  $("#passes").replaceChildren(
    ...running.map((pass) => {
      const done = el("button", { className: "primary" }, "I’m done");
      done.addEventListener("click", async () => {
        await ask("pass:end", { siteId: pass.id });
        window.close();
      });
      return el(
        "section",
        {},
        el("h1", {}, pass.name),
        el("p", { className: "elapsed" }, el("span"), el("small", {}, " passed")),
        el("p", { className: "length soft" }, `of ${pass.minutes} ${pass.minutes === 1 ? "minute" : "minutes"}, until ${timeOfDay(pass.endsAt)}`),
        done,
      );
    }),
  );
  tick();
}

function tick() {
  document.querySelectorAll(".elapsed span").forEach((node, i) => {
    node.textContent = clockText(elapsed(running[i], Date.now()));
  });
}

$("#settings").addEventListener("click", async () => {
  await browser.runtime.openOptionsPage();
  window.close();
});
setInterval(tick, 500);
onChanged(refresh);
refresh();
