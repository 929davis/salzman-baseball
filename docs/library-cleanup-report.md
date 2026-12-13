# Exercise library cleanup (V8): report

Branch: `library-cleanup-v8` (not pushed, not merged). Date: 2026-12-13.

## 1. Inspection (written before any change)

**Where the library lives**

| What | Where |
|---|---|
| Built-in library | `BUILT_IN_EXERCISES` in `app/coach/page.tsx`, lines 159 to 448 (258 entries before this cleanup) |
| Coach-added exercises | Supabase table `custom_exercises` (read at `app/coach/page.tsx:665`, written at 1058, 1093, 1143, 1157). No migration file for it in `sql/`. Not visible from the repo, so not touched or counted here |
| Per-exercise edits made in the app | `overrides[ex.id]` is merged over the built-in entry in `EXERCISE_DB` (`app/coach/page.tsx:619`). An override on a description will hide a rewritten built-in description |
| Deprecated flag | `sql/exercise_library_deprecated.sql` and the `deprecated` field on each entry |
| Retired-exercise check | `lib/engine/deprecatedGate.ts` (`checkDeprecated`): a deprecated exercise is refused when added to a program, with a plain reason |
| Markdown export for Claude | Not in the repo. `Salzman_Exercise_Library_For_Claude.md` was produced by hand outside the repo (Downloads). No generator exists |

**Exercise shape (before)**

`{ id, name, pattern, category, cns, description, movement_category, equipment_tier, deprecated, throwing_phase }`

- `id`: `ex_###`, `imp_###`, `td_###`, `apr_###` by origin. Custom ones get their own `exercise_id`.
- `category` is one of the seven program sections: Pre-Throwing, Throwing, Post-Throwing, Speed/Power, Main Exercises, Accessory, Recovery.
- `cns` is `High`, `Moderate` or `Low` (central nervous system load).
- `movement_category` is a snake_case tag (34 values, or null). `equipment_tier` is `E1`, `E2`, `E3` or null. `throwing_phase` is one of Constrain, Move, Time, Bounce, Adapt, Transfer, Compete or null.

**How the paste parser matches names** (`parseAndImportProgram`, `app/coach/page.tsx:902`)

- Line shape: `DAY | Category | Exercise | Prescription | optional superset label` (the day can also be a header line).
- Name match is **exact, case-insensitive**, against `BUILT_IN_EXERCISES` plus `custom_exercises`. No fuzzy matching and **no alias support before this cleanup**.
- A name that is not found is reported as `Not in library: <name>`.
- A name that is found but deprecated is reported as `"<name>" is deprecated and can no longer be added to new programs.` (so a retired name is still recognised, with a clear reason, rather than reported as missing).
- The prescription token after `@` still accepts `I1` to `I5` (throwing effort). That is part of the paste format, not description wording, and is unchanged.

**Saved programs.** A program stores a copy of each item (id, name, sets, reps, description). It does not look the exercise up again, so deprecating or renaming a library entry cannot break a saved program.

**Pickers and the Claude prompt.** The exercise picker, the Library tab and the recommendations already skip `deprecated` entries. The prompt that grounds the AI uses `!e.deprecated`.

## 2 onwards

Filled in below as the work is done.
