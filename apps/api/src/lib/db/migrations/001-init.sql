-- Shukatsu schema version 1 (node:sqlite, SQLite 3.45+).
-- The database module runs this file inside one BEGIN IMMEDIATE transaction after re-reading
-- PRAGMA user_version, then sets PRAGMA user_version = 1. The file itself opens no transaction.
--
-- Conventions
--   Times   TEXT, UTC, exactly 'YYYY-MM-DDTHH:MM:SS.sssZ'. The CHECK compares the value with
--           strftime's own rendering, so only real instants in that one form are stored and
--           string order is time order.
--   Dates   TEXT 'YYYY-MM-DD', checked the same way.
--   Ids     TEXT with a kind prefix (app_, rnd_, pst_ ...), made by the server.
--   JSON    TEXT checked with json_valid; its shape is owned by the Zod schema named in the comment.
--   NULL    always has one stated meaning, written next to the column.

-- ───────────────────────── Profile facts (one row) ─────────────────────────

CREATE TABLE profile (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  revision    INTEGER NOT NULL CHECK (revision >= 1),
  facts       TEXT    NOT NULL CHECK (json_valid(facts)),            -- ProfileFacts
  updated_at  TEXT    NOT NULL CHECK (updated_at IS strftime('%Y-%m-%dT%H:%M:%fZ', updated_at))
) STRICT;

-- ───────────────────────── Rules: append-only versions ─────────────────────────
-- The current rules are the row with the highest version. An application points at the version
-- it was screened under, so that row can never change or disappear under it.

CREATE TABLE rules_versions (
  version     INTEGER PRIMARY KEY CHECK (version >= 1),
  created_at  TEXT NOT NULL CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%fZ', created_at)),
  source      TEXT NOT NULL CHECK (source IN ('app', 'ai')),          -- who wrote it: the web app or an MCP client
  note        TEXT NOT NULL CHECK (length(note) <= 500),              -- the user's words for the change, '' if none
  change_kind TEXT NOT NULL CHECK (change_kind IN ('first', 'tightens', 'loosens')),
  rules       TEXT NOT NULL CHECK (json_valid(rules))                 -- Rules
) STRICT;

CREATE TRIGGER rules_versions_append_only
BEFORE UPDATE ON rules_versions
BEGIN
  SELECT RAISE(ABORT, 'rules_versions is append-only');
END;

-- ───────────────────────── Answer bank (profile scope only) ─────────────────────────
-- There is no scope column: an answer given "just this time" is never written anywhere.

CREATE TABLE answers (
  id            TEXT PRIMARY KEY CHECK (id GLOB 'ans_?*'),
  field_kind    TEXT NOT NULL CHECK (field_kind IN ('short_text', 'long_text', 'yes_no', 'number', 'single_choice', 'multi_choice', 'date')),
  question      TEXT NOT NULL CHECK (length(question) BETWEEN 1 AND 1000),       -- as the form worded it
  question_norm TEXT NOT NULL CHECK (length(question_norm) BETWEEN 1 AND 1000),  -- normaliseQuestion(question)
  answer        TEXT NOT NULL CHECK (json_valid(answer)),                        -- AnswerValue, same kind as field_kind
  created_at    TEXT NOT NULL CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%fZ', created_at)),
  updated_at    TEXT NOT NULL CHECK (updated_at IS strftime('%Y-%m-%dT%H:%M:%fZ', updated_at))
) STRICT;

-- Only this exact pair fills a form on its own.
CREATE UNIQUE INDEX answers_exact ON answers (question_norm, field_kind);

-- ───────────────────────── Résumé files and generated CVs ─────────────────────────

CREATE TABLE resume_files (
  id             TEXT PRIMARY KEY CHECK (id GLOB 'res_?*'),
  label          TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
  file           TEXT NOT NULL UNIQUE CHECK (file NOT LIKE '%/%' AND file NOT LIKE '%\%' AND file <> ''),  -- name inside resumes/
  original_name  TEXT NOT NULL CHECK (length(original_name) BETWEEN 1 AND 255),
  sha256         TEXT NOT NULL UNIQUE CHECK (length(sha256) = 64),
  title_keywords TEXT NOT NULL CHECK (json_valid(title_keywords)),               -- string[]
  is_default     INTEGER NOT NULL CHECK (is_default IN (0, 1)),
  added_at       TEXT NOT NULL CHECK (added_at IS strftime('%Y-%m-%dT%H:%M:%fZ', added_at))
) STRICT;

CREATE UNIQUE INDEX resume_files_one_default ON resume_files (is_default) WHERE is_default = 1;

CREATE TABLE cv_variants (
  id               TEXT PRIMARY KEY CHECK (id GLOB 'cv_?*'),
  target_title     TEXT NOT NULL CHECK (length(target_title) BETWEEN 1 AND 100),
  language         TEXT NOT NULL CHECK (language IN ('en', 'ar')),
  selection        TEXT NOT NULL CHECK (json_valid(selection)),                  -- CvSelection: fact ids and wording
  profile_revision INTEGER NOT NULL CHECK (profile_revision >= 1),               -- the facts it was built from
  file             TEXT NOT NULL UNIQUE CHECK (file NOT LIKE '%/%' AND file NOT LIKE '%\%' AND file <> ''),  -- name inside cvs/
  status           TEXT NOT NULL CHECK (status IN ('draft', 'approved')),
  approved_at      TEXT CHECK (approved_at IS NULL OR approved_at IS strftime('%Y-%m-%dT%H:%M:%fZ', approved_at)),  -- NULL = the user has not reviewed it
  created_at       TEXT NOT NULL CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%fZ', created_at)),
  CHECK ((status = 'approved') = (approved_at IS NOT NULL))
) STRICT;

-- ───────────────────────── Sites and site guides ─────────────────────────

CREATE TABLE sites (
  id                    TEXT PRIMARY KEY CHECK (id GLOB '[a-z0-9]*' AND id NOT GLOB '*[^a-z0-9-]*' AND length(id) BETWEEN 2 AND 40),
  name                  TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  home_url              TEXT NOT NULL CHECK (home_url LIKE 'https://%' OR home_url LIKE 'http://%'),
  origin                TEXT NOT NULL CHECK (origin IN ('builtin', 'added')),
  enabled               INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  -- NULL = never searched. Moved only by finish_site, and only forward.
  searched_through      TEXT CHECK (searched_through IS NULL OR searched_through IS strftime('%Y-%m-%dT%H:%M:%fZ', searched_through)),
  seconds_between_pages INTEGER NOT NULL CHECK (seconds_between_pages BETWEEN 0 AND 600),
  daily_apply_cap       INTEGER NOT NULL CHECK (daily_apply_cap BETWEEN 1 AND 500),
  created_at            TEXT NOT NULL CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%fZ', created_at))
) STRICT;

CREATE TRIGGER sites_searched_through_forward_only
BEFORE UPDATE OF searched_through ON sites
WHEN OLD.searched_through IS NOT NULL AND (NEW.searched_through IS NULL OR NEW.searched_through < OLD.searched_through)
BEGIN
  SELECT RAISE(ABORT, 'searched_through only moves forward');
END;

-- A guide is never edited: a change is a new version. A site searches with its highest version,
-- and only when that version is approved.
CREATE TABLE site_guides (
  site_id     TEXT    NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 1),
  origin      TEXT    NOT NULL CHECK (origin IN ('builtin', 'researched', 'user')),
  review      TEXT    NOT NULL CHECK (review IN ('needs_review', 'approved', 'broken')),
  reviewed_at TEXT CHECK (reviewed_at IS NULL OR reviewed_at IS strftime('%Y-%m-%dT%H:%M:%fZ', reviewed_at)),  -- NULL = not reviewed yet
  broken_note TEXT NOT NULL DEFAULT '' CHECK (length(broken_note) <= 500),
  content     TEXT    NOT NULL CHECK (json_valid(content)),                      -- SiteGuideContent
  created_at  TEXT    NOT NULL CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%fZ', created_at)),
  PRIMARY KEY (site_id, version),
  CHECK ((review = 'needs_review') = (reviewed_at IS NULL))
) STRICT, WITHOUT ROWID;

CREATE TRIGGER site_guides_content_immutable
BEFORE UPDATE OF content, origin, site_id, version ON site_guides
BEGIN
  SELECT RAISE(ABORT, 'a site guide version is immutable; save a new version');
END;

-- ───────────────────────── Rounds ─────────────────────────

CREATE TABLE rounds (
  id          TEXT PRIMARY KEY CHECK (id GLOB 'rnd_?*'),
  status      TEXT NOT NULL CHECK (status IN ('open', 'finished')),
  client      TEXT NOT NULL CHECK (length(client) <= 100),                       -- MCP clientInfo.name, '' if not sent
  started_at  TEXT NOT NULL CHECK (started_at IS strftime('%Y-%m-%dT%H:%M:%fZ', started_at)),
  finished_at TEXT CHECK (finished_at IS NULL OR finished_at IS strftime('%Y-%m-%dT%H:%M:%fZ', finished_at)),  -- NULL = still open
  CHECK ((status = 'open') = (finished_at IS NULL))
) STRICT;

-- One open round across every process sharing the file.
CREATE UNIQUE INDEX rounds_one_open ON rounds (status) WHERE status = 'open';

-- One row per site in a round: the window it was given and how its search ended.
CREATE TABLE round_sites (
  round_id       TEXT    NOT NULL REFERENCES rounds (id) ON DELETE CASCADE,
  site_id        TEXT    NOT NULL REFERENCES sites (id) ON DELETE RESTRICT,
  guide_version  INTEGER NOT NULL,
  window_from    TEXT    NOT NULL CHECK (window_from IS strftime('%Y-%m-%dT%H:%M:%fZ', window_from)),
  window_to      TEXT    NOT NULL CHECK (window_to IS strftime('%Y-%m-%dT%H:%M:%fZ', window_to)),
  first_search   INTEGER NOT NULL CHECK (first_search IN (0, 1)),                -- 1 = window_from came from the user's look-back, not searched_through
  filter         TEXT    NOT NULL CHECK (json_valid(filter)),                    -- FilterChoice
  state          TEXT    NOT NULL CHECK (state IN ('pending', 'finished', 'stopped')),
  coverage       TEXT CHECK (coverage IS NULL OR coverage IN ('complete', 'partial')),          -- NULL unless finished
  -- The part of the window the site could not show; both NULL unless coverage = 'partial'.
  uncovered_from TEXT CHECK (uncovered_from IS NULL OR uncovered_from IS strftime('%Y-%m-%dT%H:%M:%fZ', uncovered_from)),
  uncovered_to   TEXT CHECK (uncovered_to IS NULL OR uncovered_to IS strftime('%Y-%m-%dT%H:%M:%fZ', uncovered_to)),
  stop_reason    TEXT CHECK (stop_reason IS NULL OR stop_reason IN ('needs_sign_in', 'bot_check', 'rate_limited', 'guide_broken', 'browser_lost', 'user_stopped', 'round_closed')),  -- NULL unless stopped
  help           TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(help)),         -- HelpKind[] needed while searching this site
  ended_at       TEXT CHECK (ended_at IS NULL OR ended_at IS strftime('%Y-%m-%dT%H:%M:%fZ', ended_at)),  -- NULL = pending
  PRIMARY KEY (round_id, site_id),
  FOREIGN KEY (site_id, guide_version) REFERENCES site_guides (site_id, version) ON DELETE RESTRICT,
  CHECK (window_from < window_to),
  CHECK ((state = 'pending') = (ended_at IS NULL)),
  CHECK ((state = 'finished') = (coverage IS NOT NULL)),
  CHECK ((state = 'stopped') = (stop_reason IS NOT NULL)),
  CHECK ((coverage IS 'partial') = (uncovered_from IS NOT NULL)),
  CHECK ((uncovered_from IS NULL) = (uncovered_to IS NULL)),
  CHECK (uncovered_from IS NULL OR (uncovered_from >= window_from AND uncovered_from < uncovered_to AND uncovered_to <= window_to))
) STRICT, WITHOUT ROWID;

-- ───────────────────────── Applications ─────────────────────────
-- One row per job the user saved, claimed or applied to. `posting_id` and postings.application_id
-- point at each other and are checked at COMMIT, so no transaction can leave an application
-- without a posting snapshot, whichever code version wrote it. claim_application writes both.

CREATE TABLE applications (
  id              TEXT PRIMARY KEY CHECK (id GLOB 'app_?*'),
  company         TEXT NOT NULL CHECK (length(company) BETWEEN 1 AND 200),        -- as shown; 'Confidential' etc. for a hidden employer
  company_norm    TEXT NOT NULL CHECK (length(company_norm) <= 200),              -- normaliseCompany(); '' when employer_hidden = 1
  employer_hidden INTEGER NOT NULL CHECK (employer_hidden IN (0, 1)),
  title           TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  title_norm      TEXT NOT NULL CHECK (length(title_norm) BETWEEN 1 AND 200),     -- normaliseTitle()
  site_id         TEXT REFERENCES sites (id) ON DELETE RESTRICT,                  -- NULL = found outside any known site
  round_id        TEXT REFERENCES rounds (id) ON DELETE SET NULL,                 -- NULL = not claimed in a round
  posting_id      TEXT NOT NULL REFERENCES postings (id) DEFERRABLE INITIALLY DEFERRED,  -- the first snapshot

  stage           TEXT NOT NULL CHECK (stage IN ('saved', 'submitting', 'applied', 'assessment', 'interview', 'offer', 'rejected', 'withdrawn')),
  stage_actor     TEXT NOT NULL CHECK (stage_actor IN ('ai', 'user')),            -- who made the latest stage change: an MCP client or the web app
  stage_note      TEXT NOT NULL DEFAULT '' CHECK (length(stage_note) <= 500),
  revision        INTEGER NOT NULL CHECK (revision >= 1),

  -- The latest claim. Both NULL = never claimed (saved by hand, or applied outside Shukatsu).
  -- What the gate decided, and which asks the user passed, is the claim's row in `screenings`.
  rules_version   INTEGER REFERENCES rules_versions (version) ON DELETE RESTRICT,
  claimed_at      TEXT CHECK (claimed_at IS NULL OR claimed_at IS strftime('%Y-%m-%dT%H:%M:%fZ', claimed_at)),

  -- Why a claim ended without a submission; 'none' when that never happened.
  not_submitted   TEXT NOT NULL DEFAULT 'none' CHECK (not_submitted IN ('none', 'left_for_user', 'account_wall', 'bot_check', 'posting_closed', 'rule_break_in_form', 'no_ai_attestation', 'assessment_in_flow', 'upload_unreachable', 'site_error', 'user_declined')),

  -- Proof of submission. All NULL before 'applied'.
  applied_at      TEXT CHECK (applied_at IS NULL OR applied_at IS strftime('%Y-%m-%dT%H:%M:%fZ', applied_at)),
  applied_proof   TEXT CHECK (applied_proof IS NULL OR applied_proof IN ('success_marker', 'user_said')),
  success_marker  TEXT CHECK (success_marker IS NULL OR length(success_marker) BETWEEN 1 AND 500),  -- the site's own words; NULL unless proof = success_marker

  -- The CV that went out.
  cv_kind         TEXT NOT NULL DEFAULT 'not_recorded' CHECK (cv_kind IN ('not_recorded', 'site_profile', 'resume_file', 'cv_variant')),
  resume_file_id  TEXT REFERENCES resume_files (id) ON DELETE RESTRICT,
  cv_variant_id   TEXT REFERENCES cv_variants (id) ON DELETE RESTRICT,

  help            TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(help)),            -- HelpKind[] the user had to do for this job
  deadline        TEXT CHECK (deadline IS NULL OR deadline IS strftime('%Y-%m-%dT%H:%M:%fZ', deadline)),  -- NULL = no deadline
  deadline_note   TEXT NOT NULL DEFAULT '' CHECK (length(deadline_note) <= 300),
  notes           TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 5000),
  created_at      TEXT NOT NULL CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%fZ', created_at)),
  updated_at      TEXT NOT NULL CHECK (updated_at IS strftime('%Y-%m-%dT%H:%M:%fZ', updated_at)),

  CHECK ((employer_hidden = 1) = (company_norm = '')),
  CHECK ((rules_version IS NULL) = (claimed_at IS NULL)),
  CHECK (stage <> 'submitting' OR claimed_at IS NOT NULL),
  CHECK ((stage IN ('saved', 'submitting')) = (applied_at IS NULL)),
  CHECK ((applied_at IS NULL) = (applied_proof IS NULL)),
  CHECK ((applied_proof IS 'success_marker') = (success_marker IS NOT NULL)),
  -- confirm_application records the CV with the success marker.
  CHECK (applied_proof IS NOT 'success_marker' OR cv_kind <> 'not_recorded'),
  CHECK (not_submitted = 'none' OR stage = 'saved'),
  CHECK ((cv_kind = 'resume_file') = (resume_file_id IS NOT NULL)),
  CHECK ((cv_kind = 'cv_variant') = (cv_variant_id IS NOT NULL))
) STRICT;

CREATE INDEX applications_company_title ON applications (company_norm, title_norm);
CREATE INDEX applications_stage ON applications (stage, updated_at);
CREATE INDEX applications_round ON applications (round_id) WHERE round_id IS NOT NULL;
CREATE INDEX applications_site_claimed ON applications (site_id, claimed_at) WHERE claimed_at IS NOT NULL;
CREATE INDEX applications_deadline ON applications (deadline) WHERE deadline IS NOT NULL;

-- The site's own job id. The primary key is the last guard against a second application for
-- one job: two processes that both pass the check in claim_application still collide here.
CREATE TABLE application_keys (
  site_id        TEXT NOT NULL REFERENCES sites (id) ON DELETE RESTRICT,
  site_job_id    TEXT NOT NULL CHECK (length(site_job_id) BETWEEN 1 AND 200),
  application_id TEXT NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
  PRIMARY KEY (site_id, site_job_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX application_keys_application ON application_keys (application_id);

-- Every URL form ever seen for an application, including aggregator copies and region re-lists.
CREATE TABLE application_urls (
  url_norm       TEXT PRIMARY KEY CHECK (length(url_norm) BETWEEN 1 AND 2048),    -- normaliseUrl(url)
  url            TEXT NOT NULL CHECK (length(url) BETWEEN 1 AND 2048),
  application_id TEXT NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
  first_seen_at  TEXT NOT NULL CHECK (first_seen_at IS strftime('%Y-%m-%dT%H:%M:%fZ', first_seen_at))
) STRICT, WITHOUT ROWID;

CREATE INDEX application_urls_application ON application_urls (application_id);

-- Posting snapshots: text only, capped, never changed after insert. The page PDF may arrive later.
CREATE TABLE postings (
  id             TEXT PRIMARY KEY CHECK (id GLOB 'pst_?*'),
  application_id TEXT NOT NULL REFERENCES applications (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  captured_at    TEXT NOT NULL CHECK (captured_at IS strftime('%Y-%m-%dT%H:%M:%fZ', captured_at)),
  source_url     TEXT NOT NULL CHECK (length(source_url) BETWEEN 1 AND 2048),
  text           TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 100000),
  text_sha256    TEXT NOT NULL CHECK (length(text_sha256) = 64),
  form_questions TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(form_questions)),   -- string[]: questions the form asked
  pdf_file       TEXT CHECK (pdf_file IS NULL OR (pdf_file NOT LIKE '%/%' AND pdf_file NOT LIKE '%\%' AND pdf_file <> '')),  -- name inside postings/; NULL = no page PDF
  UNIQUE (application_id, text_sha256)
) STRICT;

CREATE TRIGGER postings_text_immutable
BEFORE UPDATE OF text, text_sha256, application_id, captured_at, source_url ON postings
BEGIN
  SELECT RAISE(ABORT, 'a posting snapshot is immutable');
END;

-- Stage history is written by triggers, so no code path can change a stage without a history row.
CREATE TABLE stage_events (
  application_id TEXT    NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
  seq            INTEGER NOT NULL CHECK (seq >= 1),
  from_stage     TEXT CHECK (from_stage IS NULL OR from_stage IN ('saved', 'submitting', 'applied', 'assessment', 'interview', 'offer', 'rejected', 'withdrawn')),  -- NULL = the row was created in to_stage
  to_stage       TEXT    NOT NULL CHECK (to_stage IN ('saved', 'submitting', 'applied', 'assessment', 'interview', 'offer', 'rejected', 'withdrawn')),
  actor          TEXT    NOT NULL CHECK (actor IN ('ai', 'user')),
  note           TEXT    NOT NULL CHECK (length(note) <= 500),
  at             TEXT    NOT NULL CHECK (at IS strftime('%Y-%m-%dT%H:%M:%fZ', at)),
  PRIMARY KEY (application_id, seq)
) STRICT, WITHOUT ROWID;

CREATE TRIGGER applications_stage_created
AFTER INSERT ON applications
BEGIN
  INSERT INTO stage_events (application_id, seq, from_stage, to_stage, actor, note, at)
  VALUES (NEW.id, 1, NULL, NEW.stage, NEW.stage_actor, NEW.stage_note, NEW.created_at);
END;

-- Legal moves. 'submitting' is entered only from 'saved' (claim_application), and nothing that
-- was applied can go back to a stage from which it could be submitted again.
CREATE TRIGGER applications_stage_legal
BEFORE UPDATE OF stage ON applications
WHEN OLD.stage <> NEW.stage AND NOT (
     (OLD.stage = 'saved'      AND NEW.stage IN ('submitting', 'applied'))
  OR (OLD.stage = 'submitting' AND NEW.stage IN ('applied', 'saved'))
  OR (OLD.stage IN ('applied', 'assessment', 'interview', 'offer', 'rejected', 'withdrawn')
      AND NEW.stage IN ('applied', 'assessment', 'interview', 'offer', 'rejected', 'withdrawn'))
)
BEGIN
  SELECT RAISE(ABORT, 'illegal stage change');
END;

CREATE TRIGGER applications_stage_changed
AFTER UPDATE OF stage ON applications
WHEN OLD.stage <> NEW.stage
BEGIN
  INSERT INTO stage_events (application_id, seq, from_stage, to_stage, actor, note, at)
  VALUES (
    NEW.id,
    (SELECT COALESCE(MAX(seq), 0) + 1 FROM stage_events WHERE application_id = NEW.id),
    OLD.stage, NEW.stage, NEW.stage_actor, NEW.stage_note, NEW.updated_at
  );
END;

-- ───────────────────────── Screenings: every decision about a job ─────────────────────────
-- The gate writes one row per claim_application call (claimed, blocked, ask); skip_job writes the
-- AI's own skips and the jobs left over at a daily cap. The round report is a query over this
-- table, not the AI's arithmetic. A later claim passes an ask only by citing the ask's id; the
-- claim that used it is then written into the ask's `resolved_by`, once.

CREATE TABLE screenings (
  id             TEXT PRIMARY KEY CHECK (id GLOB 'scr_?*'),
  round_id       TEXT REFERENCES rounds (id) ON DELETE CASCADE,                   -- NULL = outside a round
  site_id        TEXT REFERENCES sites (id) ON DELETE RESTRICT,                   -- NULL = a site with no guide
  site_job_id    TEXT CHECK (site_job_id IS NULL OR length(site_job_id) BETWEEN 1 AND 200),  -- NULL = no id the guide could read
  url_norm       TEXT NOT NULL CHECK (length(url_norm) BETWEEN 1 AND 2048),      -- normaliseUrl(first URL); the job's key when it has no id
  url            TEXT NOT NULL CHECK (length(url) BETWEEN 1 AND 2048),
  company        TEXT NOT NULL CHECK (length(company) BETWEEN 1 AND 200),
  title          TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  actor          TEXT NOT NULL CHECK (actor IN ('gate', 'ai')),
  outcome        TEXT NOT NULL CHECK (outcome IN ('claimed', 'blocked', 'ask', 'skipped', 'left_over')),
  detail         TEXT NOT NULL CHECK (json_valid(detail)),                        -- ScreeningDetail for this outcome
  rules_version  INTEGER REFERENCES rules_versions (version) ON DELETE RESTRICT,  -- NULL = the AI's own decision
  application_id TEXT REFERENCES applications (id) ON DELETE CASCADE,            -- set only on 'claimed'
  resolved_by    TEXT REFERENCES screenings (id) ON DELETE SET NULL,             -- set only on an 'ask' a later claim cited; NULL = still open
  created_at     TEXT NOT NULL CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%fZ', created_at)),
  CHECK ((actor = 'gate') = (outcome IN ('claimed', 'blocked', 'ask'))),
  CHECK ((actor = 'gate') = (rules_version IS NOT NULL)),
  CHECK ((outcome = 'claimed') = (application_id IS NOT NULL)),
  CHECK (resolved_by IS NULL OR outcome = 'ask'),
  CHECK (site_job_id IS NULL OR site_id IS NOT NULL),
  CHECK (round_id IS NULL OR site_id IS NOT NULL)
) STRICT;

CREATE INDEX screenings_round ON screenings (round_id, site_id, outcome) WHERE round_id IS NOT NULL;
CREATE INDEX screenings_job_id ON screenings (site_id, site_job_id) WHERE site_job_id IS NOT NULL;
CREATE INDEX screenings_url ON screenings (url_norm);
CREATE INDEX screenings_application ON screenings (application_id) WHERE application_id IS NOT NULL;

CREATE TRIGGER screenings_immutable
BEFORE UPDATE OF id, round_id, site_id, site_job_id, url_norm, url, company, title, actor, outcome, detail, rules_version, application_id, created_at ON screenings
BEGIN
  SELECT RAISE(ABORT, 'a screening is a record; it never changes');
END;

-- An ask is resolved once, and only by a claim on the same job (same site job id, else same URL).
CREATE TRIGGER screenings_resolve_once
BEFORE UPDATE OF resolved_by ON screenings
WHEN NEW.resolved_by IS NOT NULL AND (
     OLD.resolved_by IS NOT NULL
  OR NOT EXISTS (
       SELECT 1 FROM screenings AS c
       WHERE c.id = NEW.resolved_by
         AND c.outcome = 'claimed'
         AND ((NEW.site_job_id IS NOT NULL AND c.site_id IS NEW.site_id AND c.site_job_id IS NEW.site_job_id)
              OR (NEW.site_job_id IS NULL AND c.url_norm = NEW.url_norm))
     )
)
BEGIN
  SELECT RAISE(ABORT, 'an ask is resolved once, by a claim on the same job');
END;

-- ───────────────────────── Leads ─────────────────────────
-- Jobs not yet in the tracker: from public feeds, or left over when a site's daily cap was hit
-- (the round's screening row says why; the lead is what the next round opens first).

CREATE TABLE leads (
  id             TEXT PRIMARY KEY CHECK (id GLOB 'lead_?*'),
  source_kind    TEXT NOT NULL CHECK (source_kind IN ('feed', 'round')),
  source         TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 40),           -- feed name, or sites.id for a round leftover
  source_job_id  TEXT NOT NULL CHECK (length(source_job_id) BETWEEN 1 AND 200),
  url            TEXT NOT NULL CHECK (length(url) BETWEEN 1 AND 2048),
  company        TEXT NOT NULL CHECK (length(company) BETWEEN 1 AND 200),
  company_norm   TEXT NOT NULL,
  title          TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  title_norm     TEXT NOT NULL,
  dedupe_key     TEXT NOT NULL,                                                   -- one role listed by several feeds shares it
  details        TEXT NOT NULL CHECK (json_valid(details)),                       -- LeadDetails
  score          REAL CHECK (score IS NULL OR score BETWEEN 0 AND 100),           -- NULL = not ranked (round leftovers)
  decision       TEXT NOT NULL CHECK (decision IN ('new', 'saved', 'skipped')),
  application_id TEXT REFERENCES applications (id) ON DELETE SET NULL,            -- set when decision = 'saved'
  posted_at      TEXT CHECK (posted_at IS NULL OR posted_at IS strftime('%Y-%m-%dT%H:%M:%fZ', posted_at)),  -- NULL = the source gave no date
  fetched_at     TEXT NOT NULL CHECK (fetched_at IS strftime('%Y-%m-%dT%H:%M:%fZ', fetched_at)),
  closed_at      TEXT CHECK (closed_at IS NULL OR closed_at IS strftime('%Y-%m-%dT%H:%M:%fZ', closed_at)),  -- NULL = still listed
  UNIQUE (source_kind, source, source_job_id),
  CHECK (application_id IS NULL OR decision = 'saved')
) STRICT;

CREATE INDEX leads_open ON leads (decision, score) WHERE closed_at IS NULL;
CREATE INDEX leads_dedupe ON leads (dedupe_key);

CREATE TABLE watched_companies (
  ats         TEXT NOT NULL CHECK (ats IN ('greenhouse', 'lever', 'ashby')),
  board_token TEXT NOT NULL CHECK (length(board_token) BETWEEN 1 AND 100),
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  added_at    TEXT NOT NULL CHECK (added_at IS strftime('%Y-%m-%dT%H:%M:%fZ', added_at)),
  PRIMARY KEY (ats, board_token)
) STRICT, WITHOUT ROWID;

-- When each feed was last read, so find_jobs does not hit a source more often than its terms allow.
CREATE TABLE feed_fetches (
  source     TEXT PRIMARY KEY CHECK (length(source) BETWEEN 1 AND 140),
  fetched_at TEXT NOT NULL CHECK (fetched_at IS strftime('%Y-%m-%dT%H:%M:%fZ', fetched_at)),
  ok         INTEGER NOT NULL CHECK (ok IN (0, 1)),
  error      TEXT NOT NULL DEFAULT '' CHECK (length(error) <= 500)
) STRICT, WITHOUT ROWID;
