# Settings: export, import, delete

Settings shows the data folder with its size and counts, exports everything to one SQLite file, imports such a file in place of the current data after a warning, refuses a file that is not an export, and deletes everything after a typed confirmation. It also sets the letter and essay permissions, the longest cover letter and the theme, which this journey does not drive.

## Sub-features

- `data-folder-counts`: the folder path and "1 application" after one saved job; "Show folder" raises no error.
- `export`: "Export to a file" downloads `shukatsu-export-YYYY-MM-DD.db`, says "Saved … to Downloads.", the file opens as SQLite with the one application, and no `export-*` temp file is left in the data folder.
- `import-round-trip`: after a second job (Globex), importing the export replaces the data: toast "Imported shukatsu-export-…", the dialog closes, the database and tracker hold Acme only, no `import-*` temp file is left.
- `import-refuses-non-export`: a 5-byte `not-an-export.db` gets an alert "not a Shukatsu export" in the dialog and the data stays.
- `delete-everything`: the confirm button stays disabled for "delete" and enables for "delete everything"; afterwards the app is on onboarding, the database has no applications or postings, the folder is still there and `0700`, and Settings shows "0 applications".

## How to get to it (user POV)

- The gear link `Settings` in the header (in the `Menu` below 960 px).

## Driving it with verify.mjs

Preconditions:

- Empty scratch home; onboarding skipped; MCP `save_job` "Acme / Frontend Engineer".

- **Folder.** `node .claude/skills/verify-shukatsu/verify.mjs settings`: link `Settings`; the home path and `1 application` visible; click `Show folder`; no text `The folder could not be opened from here.`.
- **Export.** Click `Export to a file`; the download is saved to the evidence folder; status `Saved shukatsu-export-….db to Downloads`; `SELECT company FROM applications` on the file gives `Acme`.
- **Import.** MCP `save_job` "Globex"; Tracker shows `React Developer`. Settings, click `Import a file`; dialog heading `Import replaces your data`; click `Choose a file and replace`, set the export in the file chooser: text `Imported shukatsu-export-…`, dialog hidden; database companies `Acme`; Tracker shows `Frontend Engineer` and no `Globex`.
- **Refused import.** Same path with `not-an-export.db`: the dialog's `alert` matches `not a Shukatsu export`; one application in the database; Escape closes the dialog.
- **Delete.** Click `Delete everything`; in the dialog the `Delete everything` button is disabled; fill the `to confirm` field with `delete` (still disabled), then `delete everything`; click it. URL `/onboarding`; zero applications and postings; home mode `700`; skip onboarding, Settings shows `0 applications`.

## Gotchas

- "Show folder" runs the recording opener, so the step proves the route and the opener ran, not that Finder opened.
- "Saved … to Downloads" is the app's wording; under Playwright the file lands in a temp download, and the script saves it to the evidence folder itself.
- The export carries the database and the files in `resumes/`, `cvs/` and `postings/` (an `export_files` table in the copy). `export` and `import-round-trip` do not yet check a stored file survives the round trip.
- "Report a problem on GitHub" links to a repository address whose owner part is a known placeholder, so it is not asserted.
