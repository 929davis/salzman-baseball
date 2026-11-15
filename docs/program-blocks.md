# Multi-week program blocks and the Ask Claude button

## Importing a 4-week block (coach, Program tab, Import)

Paste or upload a .txt file. Same exercise rows as the one-week import, with a week header above each week:

```
# lines starting with # are ignored
BLOCK: Pre-Season Build          (optional name)
WEEK 1 | Accumulation            (phase after the | is optional)
MONDAY
Main Exercises | Trap Bar Deadlift | 3x3 @ RPE 8
TUESDAY
Throwing | Flat Ground | 30 @ I3
WEEK 2 | Accumulation
MONDAY
...
```

- Weeks must be numbered 1, 2, 3... with none missing (2 to 12 weeks; 4 is the normal case).
- Pick which Monday Week 1 starts on (default: this week). Week 2 goes on the next Monday, and so on.
- Text without WEEK headers still imports as a single week, exactly as before.
- Weeks that already hold exercises are replaced, after a confirmation that lists them.
- Every exercise goes through the same checks as a normal import (library name, retired exercises,
  equipment, throwing intent), and each week reports what it skipped.
- Upcoming weeks can be edited like the current week. They do not count as this week's training load
  (the rules engine only reads the current week), and athletes do not see them until their week starts.

## Week / phase label

Needs four optional columns on `programs`: run `sql/programs_block_phase.sql` once in the Supabase SQL Editor.
Until then a block still imports fully; only the label is missing, and the import result says so.
Once present: the coach Program tab shows "Week 2 of 4 · Accumulation" with Wk 1-4 buttons, and the athlete
Program tab shows the same label with a four-step progress bar.

## Ask Claude (coach Program tab)

Two choices instead of one long prompt:

- **Review this week**: this athlete's computed rules + this week's program, asks for at most 6 bullets.
- **Draft next week**: adds the exercise library names, asks for output that pastes straight into Import.

The ~95,000-character principles document is no longer sent by default (it was about 24,000 tokens every
click). Tick "Include the full principles document" to add it. The result line under the buttons shows the
prompt's size. The athlete's current block week and phase are included when the label exists.
