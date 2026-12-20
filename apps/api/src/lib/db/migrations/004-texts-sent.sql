-- The letters and essay answers typed into an application form, each passing check_text when it was recorded.
ALTER TABLE applications ADD COLUMN texts_sent TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(texts_sent));
