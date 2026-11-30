-- 003_problem_bank.sql — metadata for the problem bank (src/bank).
--
-- difficulty/tags: for browsing and filtering in the dashboard's Problems tab.
-- editorial:       {"language","source"} — a public sample solution. Unlike `reference` (hidden,
--                  used by the analysers), an editorial is meant to be shown, like a contest
--                  editorial; the API refuses it while the problem is in a running contest.
ALTER TABLE problems ADD COLUMN difficulty TEXT CHECK (difficulty IN ('easy', 'medium', 'hard'));
ALTER TABLE problems ADD COLUMN tags TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE problems ADD COLUMN editorial JSONB;
CREATE INDEX problems_tags_idx ON problems USING GIN (tags);
