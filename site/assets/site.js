const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const spoken = $("#spoken");
const say = (text) => {
  spoken.textContent = "";
  requestAnimationFrame(() => {
    spoken.textContent = text;
  });
};

for (const pre of $$("pre.cmd")) {
  const wrap = document.createElement("div");
  wrap.className = "cmd-wrap";
  pre.replaceWith(wrap);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy";
  button.textContent = "Copy";
  const first = pre.textContent.trim().split("\n")[0];
  button.setAttribute("aria-label", `Copy: ${first}`);
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(pre.textContent.trim());
      button.textContent = "Copied";
      say("Copied to the clipboard.");
    } catch {
      getSelection().selectAllChildren(pre);
      say("Could not copy. The command is selected, so you can copy it yourself.");
    }
    setTimeout(() => {
      button.textContent = "Copy";
    }, 2000);
  });
  wrap.append(pre, button);
}
