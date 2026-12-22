-- Where a saved answer came from: `same_as` names the saved question it is another wording of, `facts` quotes what the AI
-- worked it out from (AnswerFact[]); neither means the user gave it.
ALTER TABLE answers ADD COLUMN same_as TEXT REFERENCES answers (id) ON DELETE CASCADE CHECK (same_as <> id);
ALTER TABLE answers ADD COLUMN facts TEXT CHECK (facts IS NULL OR (json_valid(facts) AND same_as IS NULL));
