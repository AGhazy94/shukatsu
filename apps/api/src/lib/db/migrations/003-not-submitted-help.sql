-- A claim released for a reason that needs the user carries that help kind when it named none, as settle now records.
UPDATE applications
SET help = CASE not_submitted
  WHEN 'left_for_user' THEN '["other"]'
  WHEN 'account_wall' THEN '["sign_in"]'
  WHEN 'bot_check' THEN '["bot_check"]'
  WHEN 'assessment_in_flow' THEN '["assessment"]'
  WHEN 'upload_unreachable' THEN '["file_upload"]'
END
WHERE help = '[]'
  AND not_submitted IN ('left_for_user', 'account_wall', 'bot_check', 'assessment_in_flow', 'upload_unreachable');
