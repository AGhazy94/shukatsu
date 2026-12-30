import type { BlockReason, NotSearched, NotSubmittedReason, SiteStopReason, SkipReason } from "@shukatsu/shared/domain";

/** Why nothing was sent, as the user would say it. */
export const NOT_SENT_LABELS: Record<NotSubmittedReason, string> = {
  left_for_user: "Left for me to finish",
  account_wall: "The site wanted an account",
  bot_check: "A bot check stopped it",
  posting_closed: "The posting had closed",
  rule_break_in_form: "The form broke one of my rules",
  no_ai_attestation: "The form bans AI help",
  assessment_in_flow: "It needed an assessment first",
  upload_unreachable: "A file upload was out of reach",
  site_error: "The site showed an error",
  user_declined: "I decided not to apply",
};

export const SKIP_LABELS: Record<SkipReason, string> = {
  stack_mismatch: "Stack outside your rules",
  seniority_mismatch: "Seniority did not fit",
  title_mismatch: "Title outside your rules",
  place_mismatch: "Place or work mode did not fit",
  residency_locked: "Residents or nationals only",
  pay_mismatch: "Pay under your floor",
  language_required: "Needs a language you did not list",
  avoid_list: "On your avoid list",
  talent_pool: "A talent pool, not an open job",
  posting_closed: "Posting closed",
  source_unreachable: "Its apply link led nowhere",
  posting_unreadable: "Posting could not be read",
  likely_scam: "Looked like a scam",
  needs_account: "Needed an account",
  user_said_no: "You said no",
  other: "Other",
};

export const BLOCK_LABELS: Record<BlockReason["code"], string> = {
  already_applied: "Already applied",
  submitted_unconfirmed: "Waiting for you to settle",
  avoid_list: "Avoid list",
  company_status: "Avoided company",
  place: "Place or work mode",
  residency: "Residents or nationals only",
  pay_below_floor: "Pay under your floor",
  stack_refused: "Refused stack",
  language_required: "Needs a language you did not list",
  years_above_limit: "Asks for more years than your limit",
  shortlist_only: "Shortlist only: you apply yourself",
  daily_cap: "Daily cap reached",
};

export const NOT_SEARCHED_LABELS: Record<NotSearched["why"], string> = {
  no_such_place: "the site has no such place",
  empty_page: "the site showed an empty page",
  cut_off: "the site cut the results off",
  site_error: "the site showed an error",
};

export const STOP_LABELS: Record<SiteStopReason, string> = {
  needs_sign_in: "you were signed out",
  bot_check: "a bot check stopped it",
  rate_limited: "the site slowed requests down",
  guide_broken: "the guide stopped working",
  browser_lost: "the browser connection was lost",
  user_stopped: "you stopped it",
  round_closed: "the round closed before it finished",
};

/** A reason code from a round report, in words; a code this version does not know is shown as it is. */
export const reasonText = (labels: Record<string, string>, code: string) => labels[code] ?? code.replaceAll("_", " ");
