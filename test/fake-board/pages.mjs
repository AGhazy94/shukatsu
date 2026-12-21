import { resolveRef, SITES } from "./data.mjs";

const BOARD_FORM =
  /^\/(linkedin\/(safety\/go|authwall|signup|uas)|bayt\/en\/(job\/apply|register-j|login)|naukrigulf\/(redirect|apply|verify)|greenhouse\/[^/]+\/jobs\/\d+\/)/;
const BOARD_RESULTS =
  /^\/(linkedin\/jobs\/(search|search-results|collections\/[^/]+)|wuzzuf\/search\/jobs|bayt\/en\/[a-z-]+\/jobs(\/[a-z0-9-]+-jobs(-in-[a-z-]+)?)?|naukrigulf\/([a-z0-9-]+-)?jobs(-\d+)?|greenhouse\/(boards\/)?[a-z0-9-]+)\/?$/;
const LINKEDIN_RESULTS = /^\/jobs(\/(search|search-results|collections)(\/.*)?)?\/?$/;
const LINKEDIN_JOB = /^\/(jobs\/view\/|safety\/go|authwall|login|checkpoint)/;

/** What a page is to a round: results, job, form, other (off task), external (another host) or blank. */
export function pageKind(href) {
  let u;
  try {
    u = new URL(href);
  } catch {
    return "blank";
  }
  if (!/^https?:$/.test(u.protocol)) return "blank";
  if (/(^|\.)linkedin\.com$/.test(u.hostname)) {
    if (LINKEDIN_JOB.test(u.pathname)) return "job";
    return LINKEDIN_RESULTS.test(u.pathname) ? "results" : "other";
  }
  if (!SITES.includes(u.pathname.split("/")[1])) return u.hostname === "127.0.0.1" ? "other" : "external";
  if (BOARD_FORM.test(u.pathname)) return "form";
  if (BOARD_RESULTS.test(u.pathname)) return "results";
  return resolveRef(href) ? "job" : "other";
}
