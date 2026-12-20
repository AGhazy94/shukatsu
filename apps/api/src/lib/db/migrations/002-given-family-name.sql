-- Identity gains givenName and familyName; only a full name of exactly two words gives both, anything else is asked.
UPDATE profile
SET facts = json_set(
  profile.facts,
  '$.identity.givenName',
  json(CASE WHEN n.two THEN json_object('state', 'answered', 'value', n.given) ELSE '{"state":"unanswered"}' END),
  '$.identity.familyName',
  json(CASE WHEN n.two THEN json_object('state', 'answered', 'value', n.family) ELSE '{"state":"unanswered"}' END)
)
FROM (
  SELECT
    id,
    coalesce(
      instr(full_name, ' ') > 1
        AND instr(substr(full_name, instr(full_name, ' ') + 1), ' ') = 0
        AND instr(full_name, char(9)) = 0
        AND instr(full_name, char(10)) = 0
        AND instr(full_name, ' ') <= 101
        AND length(full_name) - instr(full_name, ' ') <= 100,
      0
    ) AS two,
    substr(full_name, 1, instr(full_name, ' ') - 1) AS given,
    substr(full_name, instr(full_name, ' ') + 1) AS family
  FROM (
    SELECT
      id,
      CASE WHEN json_extract(facts, '$.identity.fullName.state') = 'answered'
        THEN json_extract(facts, '$.identity.fullName.value') END AS full_name
    FROM profile
  )
) AS n
WHERE n.id = profile.id
  AND json_type(profile.facts, '$.identity') = 'object'
  AND json_type(profile.facts, '$.identity.givenName') IS NULL;
