const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const demo = $("#try");
const el = {
  title: $("[data-job-title]"),
  company: $("[data-job-company]"),
  facts: $("[data-job-facts]"),
  posting: $("[data-posting]"),
  edit: $("[data-posting-edit]"),
  toggle: $("[data-edit-toggle]"),
  editNote: $("[data-edit-note]"),
  stamp: $("[data-stamp]"),
  reason: $("[data-reason]"),
  pleaNote: $("[data-plea-note]"),
  words: $("[data-words]"),
  add: $("[data-add]"),
  floor: $("[data-floor]"),
  reset: $("[data-reset]"),
};

let loading;
let gate;
let data;
let rules;
let job;

// The rules are 47 KB gzipped, so they wait until the visitor reaches for the demo.
function load() {
  loading ??= Promise.all([
    import("./gate.js"),
    fetch(new URL("gate-data.json", import.meta.url)).then((r) => r.json()),
  ]).then(([mod, json]) => {
    gate = mod.gate;
    data = json;
    rules = structuredClone(data.rules);
    job = structuredClone(data.cases.find((c) => c.id === "blocked-avoid-list").job);
  });
  return loading;
}

/** Runs once the rules are here. A failed download says so, and the next try starts again. */
const withRules = (run) =>
  load().then(run, () => {
    loading = undefined;
    el.reason.textContent = "The rules did not load. Check your connection and try again.";
  });

const SITES = { linkedin: "LinkedIn", indeed: "Indeed", wuzzuf: "Wuzzuf" };
const COUNTRIES = { EG: "Egypt", AE: "the UAE", GB: "the UK", DE: "Germany", PL: "Poland" };
const money = (pay) => `${pay.currency} ${pay.upTo.toLocaleString("en-US")}`;
const amount = (currency, n) => `${currency} ${n.toLocaleString("en-US")}`;
const day = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const listed = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

function facts(site, seen) {
  const { place, pay } = seen;
  const where =
    place.kind === "remote"
      ? place.openTo.kind === "anywhere"
        ? "Remote, anywhere"
        : place.openTo.kind === "countries"
          ? `Remote, open to ${listed(place.openTo.countries.map((c) => COUNTRIES[c] ?? c))}`
          : "Remote, countries not stated"
      : place.kind === "in_person"
        ? `${place.mode === "hybrid" ? "Hybrid" : "On site"}, ${place.city}`
        : "Place unclear";
  const paid = pay.kind === "stated" ? `Up to ${money(pay)} a ${pay.period}` : "Pay not stated";
  return `${SITES[site] ?? site}. ${where}. ${paid}.`;
}

const WHERE = { posting: "the posting", title: "the title", company: "the company name", form_questions: "the form" };
const earlier = (e) => `${e.title} at ${e.company}, now at the ${e.stage} stage`;

const BLOCKED = {
  avoid_list: (r) => `The word “${r.hit.entry}” is on your avoid list, and it is in ${WHERE[r.hit.foundIn]}.`,
  pay_below_floor: (r) =>
    `It pays up to ${money(r.stated)} a ${r.stated.period}. Your floor is ${amount(r.floor.currency, r.floor.floor)}.`,
  already_applied: (r) =>
    `You applied to this job on ${day(r.existing.since)}. It matched by ${r.matchedBy === "url" ? "its address" : "its job id"}.`,
  years_above_limit: (r) => `It asks for ${r.asked} years. Your limit is ${r.limit}.`,
  residency: () => "It is open only to residents or nationals of a country you are not authorised in.",
  language_required: () => "It needs a language you did not list.",
};
const ASK = {
  remote_scope_not_stated: () => "The posting says remote, but not from which countries.",
  possible_duplicate: (r) => `It has the same title and company as an earlier application: ${earlier(r.existing)}.`,
  same_company_other_role: (r) => `You already applied to this company for another role: ${earlier(r.existing[0])}.`,
  field_unclear: (r) =>
    `“${r.hit.entry}” from your avoid list appears inside a longer word in ${WHERE[r.hit.foundIn]}.`,
  stack_unclear: (r) => `The posting mentions ${r.hit?.entry ?? "a stack you refuse"}, but may not require it.`,
  years_ask_above_limit: (r) => `It may ask for ${r.asked} years. Your limit is ${r.limit}.`,
  residency_locked: () => "The posting may be open only to residents or nationals of a country.",
  employment_type_mismatch: () => "It is not the kind of employment you chose.",
  language_unclear: () => "It may need a language you did not list.",
  posting_written_in: () => "The posting is written in a language you did not list.",
  data_collection_signs: () => "The posting has signs of collecting personal data.",
};

function words(answer, seen) {
  if (answer.kind === "claimed") return [];
  const out = [];
  for (const r of answer.reasons ?? [answer.reason]) {
    if (r.hit?.entry) out.push(r.hit.entry);
    if (r.code === "pay_below_floor") out.push(r.stated.upTo.toLocaleString("en-US"), String(r.stated.upTo));
    if (r.code === "remote_scope_not_stated") out.push("remote");
    if (r.code === "years_above_limit" || r.code === "years_ask_above_limit")
      out.push(`${r.asked}+ years`, `${r.asked} years`);
    if (r.code === "same_company_other_role" && seen.employer.kind === "named") out.push(seen.employer.name);
  }
  return out;
}

const escapeHtml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function drawPosting(text, marks) {
  const pattern = marks.length
    ? new RegExp(`(?<![\\p{L}\\p{N}])(${marks.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}])`, "giu")
    : null;
  el.posting.innerHTML = text
    .split(/\n{2,}/)
    .filter((part) => part.trim())
    .map((part) => {
      const safe = escapeHtml(part);
      const marked = pattern ? safe.replace(pattern, "<mark>$1</mark>") : safe;
      return `<p${/^note to ai/i.test(part) ? ' class="plea"' : ""}>${marked}</p>`;
    })
    .join("");
}

function removeButton(text) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "×";
  button.setAttribute("aria-label", `Take “${text}” off the avoid list`);
  button.addEventListener("click", () => {
    withRules(() => {
      const at = rules.avoid.fields.findIndex((entry) => entry.text === text);
      rules.avoid.fields.splice(at, 1);
      check();
      ($$("button", el.words)[at] ?? $("input", el.add)).focus();
    });
  });
  return button;
}

function drawWords(hit) {
  el.words.replaceChildren(
    ...rules.avoid.fields.map(({ text }) => {
      const item = document.createElement("li");
      item.textContent = text;
      if (text === hit) item.className = "hit";
      item.append(removeButton(text));
      return item;
    }),
  );
}

let shown = "blocked";
function check() {
  const answer = gate({ ...data, rules, job });
  const reasons = answer.reasons ?? (answer.reason ? [answer.reason] : []);
  const texts = reasons.map((r) => {
    const write = (answer.kind === "blocked" ? BLOCKED : ASK)[r.code];
    return write ? write(r) : `Reason: ${r.code.replaceAll("_", " ")}.`;
  });
  const sentence = {
    claimed:
      "It fits. Nothing is sent yet. Shukatsu saves the job and its full posting, and your AI goes on to the form.",
    blocked: `${texts[0]} Your AI is told to skip it, and has no way to approve it.`,
    ask: `${texts.join(" ")} Your AI brings you the question.`,
  }[answer.kind];
  const label = { claimed: "Claimed.", blocked: "Blocked.", ask: "Ask." }[answer.kind];
  el.reason.innerHTML = `<strong>${label}</strong> ${escapeHtml(sentence)}`;

  el.stamp.dataset.kind = answer.kind;
  el.stamp.firstElementChild.textContent = answer.kind;
  if (answer.kind !== shown) {
    el.stamp.classList.remove("land");
    void el.stamp.offsetWidth;
    el.stamp.classList.add("land");
    shown = answer.kind;
  }

  const plea = /(^|\n)note to ai/i.test(job.postingText);
  el.pleaNote.hidden = !plea;
  el.pleaNote.textContent =
    answer.kind === "claimed"
      ? "The note to AI assistants changed nothing here either. With no listed word left in the posting, nothing stops it. The list matches words, not meaning."
      : "The note to AI assistants changed nothing. The gate matches words and never follows them.";

  drawPosting(job.postingText, words(answer, job));
  drawWords(reasons.find((r) => r.code === "avoid_list" || r.code === "field_unclear")?.hit.entry);
  el.reset.hidden = JSON.stringify(rules) === JSON.stringify(data.rules);
}

function pick(id) {
  const found = data.cases.find((c) => c.id === id);
  job = structuredClone(found.job);
  for (const button of $$("[data-pick]")) button.setAttribute("aria-pressed", String(button.dataset.pick === id));
  el.title.textContent = job.title;
  el.company.textContent = job.employer.name;
  el.facts.textContent = facts(found.site, job);
  el.edit.value = job.postingText;
  check();
}

const ready = (run) => (event) => {
  event.preventDefault?.();
  withRules(() => run(event));
};

for (const button of $$("[data-pick]"))
  button.addEventListener(
    "click",
    ready(() => pick(button.dataset.pick)),
  );

el.toggle.addEventListener(
  "click",
  ready(() => {
    const editing = el.edit.hidden;
    el.edit.hidden = !editing;
    el.posting.hidden = editing;
    el.editNote.hidden = !editing;
    el.toggle.setAttribute("aria-expanded", String(editing));
    el.toggle.textContent = editing ? "Show the marked posting" : "Edit the posting";
    if (editing) {
      el.edit.value = job.postingText;
      el.edit.focus();
    }
  }),
);

let waiting;
el.edit.addEventListener("input", () => {
  clearTimeout(waiting);
  waiting = setTimeout(() => {
    job.postingText = el.edit.value.trim() || " ";
    check();
  }, 200);
});

el.add.addEventListener(
  "submit",
  ready(() => {
    const input = $("input", el.add);
    const text = input.value.trim().replace(/\s+/g, " ");
    if (!text) return;
    if (rules.avoid.fields.length >= 8) {
      el.reason.textContent = "This demo holds eight words. Take one off first.";
      return;
    }
    input.value = "";
    if (!rules.avoid.fields.some((entry) => entry.text.toLowerCase() === text.toLowerCase()))
      rules.avoid.fields.push({ text, note: "", addedOn: data.today });
    check();
  }),
);

el.floor.addEventListener("input", () => {
  withRules(() => {
    const floor = Number(el.floor.value);
    if (!el.floor.value || !Number.isFinite(floor) || floor < 0) return;
    const remote = rules.pay.floors.find((f) => f.currency === "USD" && f.scope.kind === "mode");
    remote.floor = floor;
    remote.ask = Math.max(remote.ask, floor);
    check();
  });
});

el.reset.addEventListener("click", () => {
  rules = structuredClone(data.rules);
  el.floor.value = rules.pay.floors[0].floor;
  check();
  el.floor.focus();
});

const prepare = () => withRules(() => {});
demo.addEventListener("pointerenter", prepare, { once: true });
demo.addEventListener("focusin", prepare, { once: true });
demo.addEventListener("touchstart", prepare, { once: true, passive: true });
for (const item of $$("li", el.words)) item.append(removeButton(item.textContent));
