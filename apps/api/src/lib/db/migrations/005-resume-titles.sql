-- No tool, route or screen ever wrote title_keywords, so every row holds '[]'; the column now links a file to job titles.
ALTER TABLE resume_files RENAME COLUMN title_keywords TO titles;
