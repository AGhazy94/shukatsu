-- `not_searched`: NotSearched[] of a finished site. `left_out_from`: the last search before this one, when the user asked
-- for fewer days than that; NULL when nothing was left out.
ALTER TABLE round_sites ADD COLUMN not_searched TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(not_searched));
ALTER TABLE round_sites ADD COLUMN left_out_from TEXT CHECK (left_out_from IS NULL OR left_out_from IS strftime('%Y-%m-%dT%H:%M:%fZ', left_out_from));

-- The job an ask was about (JobSeen), so the claim after the user's yes need not send it again. NULL on older asks.
ALTER TABLE screenings ADD COLUMN job TEXT CHECK (job IS NULL OR (json_valid(job) AND outcome = 'ask'));
DROP TRIGGER screenings_immutable;
CREATE TRIGGER screenings_immutable
BEFORE UPDATE OF id, round_id, site_id, site_job_id, url_norm, url, company, title, actor, outcome, detail, rules_version, application_id, created_at, job ON screenings
BEGIN
  SELECT RAISE(ABORT, 'a screening is a record; it never changes');
END;

-- The wait between pages is no longer kept per site; the one site with a gap has it in code.
ALTER TABLE sites DROP COLUMN seconds_between_pages;
