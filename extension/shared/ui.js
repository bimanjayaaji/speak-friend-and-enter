// Helpers for the extension's own pages.

/** Sends a request to the background script. Rejects with a readable message. */
export async function ask(type, data = {}) {
  const reply = await browser.runtime.sendMessage({ ...data, type });
  if (!reply?.ok) throw new Error(reply?.error ?? "Speak Friend and Enter is not responding.");
  return reply.value;
}

export const onChanged = (callback) =>
  browser.runtime.onMessage.addListener((message) => {
    if (message?.type === "changed") callback();
  });

export const $ = (selector, root = document) => root.querySelector(selector);

/** el("p", { className: "x" }, "text", child) — strings always become plain text, never HTML. */
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
