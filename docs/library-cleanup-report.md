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
| CSV/JSON export | `scripts/export-exercise-library.mjs` (built-ins plus `custom_exercises` plus overrides, needs the Supabase service key, writes to `exports/`). It read the library out of `app/coach/page.tsx`, so it was pointed at the new file. **Not run** (it needs the database key) |
| Markdown export for Claude | No generator existed; `Salzman_Exercise_Library_For_Claude.md` was made by hand outside the repo. A generator now exists (section 2) |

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

## 2. What changed

**Structure**
- The built-in library moved from `app/coach/page.tsx` to **`lib/exerciseLibrary.ts`** so it can be tested and exported. Checked identical entry for entry before any edit (258 entries, same text).
- New `findExerciseByName` (name, or an older name in `aliases`, ignoring capitals). The paste parser now uses it. Everything else in the parser is untouched, including the `@ I1` to `@ I5` throwing-effort token after the exercise (that is paste-format syntax, not description wording).
- Optional fields added to the exercise type: `aliases`, `target_adaptation`, `load_method`, `plain_description`, `phase_suitability`. Nothing requires them.
- `LIBRARY_VERSION = '8.0'` and `LIBRARY_LAST_CLEANED = '2026-12-13'`, printed in the header of the new export.
- **Markdown export**: `node scripts/export-library-markdown.mjs` writes `docs/Salzman_Exercise_Library_For_Claude.md` (263 live exercises, retired ones left out, older names shown). Built-in entries only; coach-added exercises and in-app edits live in Supabase and are not in it.

**Counts**: 258 before, 259 after (1 added: Ten Toes Long Toss; the nine other new entries were cut, see the update at the end). Retired: 5 (4 already, plus Reverse Throws). Live: 254.

**Added**: Ten Toes Long Toss (imp_081, Throwing, Moderate), confirmed by the coach. The other nine entries first added (imp_072 to imp_080) were cut at the coach's request; see the update at the end.

Already in the library and updated (not duplicated): Ten Toes, Trace Throws, and the six winter drills (Snap Throws, Split-Stance Snap Throws, Reverse Stationary Throws, Stepovers, Stomp and Stepovers, Slide Steps). Each winter drill now says it is done daily in winter.

**Renamed**: Moderate Long Toss to **Moderate Intent Long Toss** (imp_014). The old name is kept as an alias, so a pasted program that still says "Moderate Long Toss" resolves to the new entry (tested). Saved programs hold their own copy of the name and are not affected.

**Retired (`deprecated: true`)**: Reverse Throws (apr_005). It disappears from the picker, the Library tab and the AI prompt. The parser still finds it and refuses it with the existing message ("is deprecated and can no longer be added to new programs"), so a paste is told why rather than "Not in library". Reverse Stationary Throws is a different drill and stays.

## 3. Every changed entry, old and new side by side

### apr_005 Reverse Throws [deprecated]
- Retired (deprecated: true)

### ex_069 Trap Bar Jump [description]
- Old: Gate G1. Added load 20 to 40% of bodyweight, jump height must stay within 10% of unloaded. 3 to 5 sets of 3 to 5, speed-limited, full rest. Not stacked with another high-CNS day.
- New: Needs your coach's clearance first. Added load is 20 to 40% of bodyweight, and your jump height must stay within 10% of an unloaded jump. 3 to 5 sets of 3 to 5, moving fast, with full rest. Do not stack it on another day that is already heavy on the central nervous system (CNS).

### ex_078 Altitude Landing [description]
- Old: Gate G3. Land and stick, no rebound, start 12 in. Advance after 3 sessions with quiet landing on video and no valgus. Counts under the KEAT cap of 40 contacts.
- New: Needs your coach's clearance first. Land and stick it with no rebound, starting from 12 in. Move up after 3 sessions of quiet landings on video with no knees caving in. Counts toward the limit of 40 landing contacts.

### td_029 Ten Toes [description]
- Old: Ten Toes throwing drill. See the demonstration video for the setup and cues. Description to be confirmed by the coach.
- New: A stationary throw: your feet stay in place while you throw. See the demonstration video for the setup and cues.

### td_030 Trace Throws [description]
- Old: Trace Throws drill. See the demonstration video for the setup and cues. Description to be confirmed by the coach.
- New: Start at the release point. Trace the throwing motion backward until your hands come together, then throw from there. See the demonstration video for the cues.

### td_031 Snap Throws [description]
- Old: Teaches scapular loading and unloading with no rotation at all.
- New: Teaches scapular (shoulder blade) loading and unloading with no rotation at all. Done daily in winter.

### td_032 Split-Stance Snap Throws [description]
- Old: Same as Snap Throws (scapular loading and unloading with no rotation), performed from a split stance.
- New: Same as Snap Throws (shoulder blade loading and unloading with no rotation), performed from a split stance. Done daily in winter.

### td_033 Reverse Stationary Throws [description]
- Old: Similar to Rocker Drill throws, but the athlete starts at the release point and works backwards, for reverse chaining.
- New: Similar to Rocker Drill throws, but you start at the release point and work backward, one step at a time (reverse chaining). Done daily in winter.

### td_034 Stepovers [description]
- Old: Teaches pelvic loading and unloading into landing.
- New: Teaches pelvic (hip) loading and unloading into landing. Done daily in winter.

### td_035 Stomp and Stepovers [description]
- Old: Stomp on an elevated surface, then perform a step over throw.
- New: Stomp on an elevated surface, then perform a step over throw. Done daily in winter.

### td_036 Slide Steps [description]
- Old: Hands together, similar to pitching out of the stretch, reinforcing all of the previous concepts.
- New: Hands together, similar to pitching out of the stretch, reinforcing all of the previous concepts. Done daily in winter.

### imp_010 Flecha Javelin Throw [description]
- Old: Phase 3 Adapt implement, a ball-tipped training dart. Foam javelin or football if no Flecha. 10 to 20 throws at I3 with a full approach allowed. Counts in the throw ledger at 0.8. Prep periods only.
- New: Throw a Flecha javelin, a ball-tipped training dart, to practice throwing with a different implement. Use a foam javelin or a football if you don't have a Flecha. 10 to 20 throws at moderate effort, and a full approach is allowed. Each throw counts as 0.8 of a throw toward your throw count. Off-season and prep periods only.

### imp_011 4 oz Ball Throw [description]
- Old: Underload ball, 4 oz only. Gate T2, velocity block only, never in season. Mound or on-line only, never run-and-gun flat ground. Two modified throws for every one standard throw and end every set with the 5 oz ball. Stop at a 4% velocity drop. Ledger 1.1.
- New: Underload ball: a 4 oz ball, lighter than the standard 5 oz ball. Only for athletes your coach has cleared, in velocity-focused blocks, and never in season. Throw from the mound or on a line, never run-and-gun on flat ground. Throw two light balls for every one standard ball, and end every set with the 5 oz ball. Stop when your velocity drops 4%. Each throw counts as 1.1 throws toward your throw count.

### imp_012 6 oz Ball Throw [description]
- Old: Overload ball, 6 oz only. Gate T2, velocity block only, never in season. Mound or on-line only. Two modified throws for every one standard throw, finish every set with 5 oz. Check passive ER weekly. Stop at a 4% velocity drop. Ledger 1.1.
- New: Overload ball: a 6 oz ball, heavier than the standard 5 oz ball. A football or a softball also counts as a heavy-ball option. Only for athletes your coach has cleared, in velocity-focused blocks, and never in season. Throw from the mound or on a line. Throw two heavy balls for every one standard ball, and finish every set with the 5 oz ball. Check your passive shoulder external rotation (how far your arm turns back when someone else moves it) every week. Stop when your velocity drops 4%. Each throw counts as 1.1 throws toward your throw count.

### imp_013 Pulldown [description]
- Old: Gate T3, off-season or velocity block only. Max 1 session per 14 days, 8 to 12 max-effort throws after a full long toss build-up. Stop at a 4% velocity drop, never within 48 h of another high-CNS exposure, never the primary velocity tool. Recheck shoulder ER within 72 h.
- New: A max-effort throwing session for the off-season or velocity-focused blocks only, for athletes your coach has cleared. No more than 1 session every 14 days: 8 to 12 max-effort throws after a full long toss build-up. Stop when your velocity drops 4%. Never do it within 48 hours of another session that is heavy on the central nervous system (CNS), and never use it as your main velocity tool. Recheck your shoulder external rotation within 72 hours.

### imp_014 Moderate Long Toss -> Moderate Intent Long Toss [name, description]
- Old: I3 long toss, auto-regulated and distance never prescribed. Stop extending when mechanics, accuracy or comfort change. Low CNS. Counts as throws beyond warm-up catch distance.
- New: Long toss at moderate effort. You choose how far to throw, and distance is never prescribed. Stop moving back when your mechanics, accuracy or comfort change. Low load on the central nervous system (CNS). Counts as throws beyond warm-up catch distance.

### imp_015 High Intent Long Toss [description]
- Old: I4 long toss, auto-regulated. One per week in off-season on a day that is already high-CNS, as the build-up into weighted work. Coming in: hard on-line line drives. Max-distance throws carry the highest torque, use sparingly. 48 h before the next high-CNS exposure.
- New: Long toss at high effort. You choose how far to throw. One per week in the off-season, on a day that is already heavy on the central nervous system (CNS), as the build-up into weighted-ball work. Hard line drives on a flat path come next. Max-distance throws put the most stress on the arm, so use them sparingly. Leave 48 hours before the next heavy CNS session.

### imp_016 On-Line Flat Ground [description]
- Old: Hard on-line throws, the arm conditioning tool. I3 in general prep with distance rising before intensity. I4 to I5 only in the velocity block and preseason. Start every ramp-up on flat ground, not the mound.
- New: Hard throws on a line, the arm conditioning tool. In general prep, throw at moderate effort and build distance before effort. Use high to maximum effort only in the velocity block and pre-season. Start every ramp-up on flat ground, not the mound.

### imp_020 90/90 Drop Catch [description]
- Old: Gate T1. Light dumbbell drop and catch at 90/90 to rehearse the brake right after release. Light load only, 2 to 3 sets of 5. Counts as arm-care volume, not throws.
- New: Needs your coach's clearance first. Drop and catch a light dumbbell with your arm at 90/90 (shoulder out to the side, elbow bent 90°) to practice braking right after release. Light load only, 2 to 3 sets of 5. Counts as arm-care work, not throws.

### imp_025 Finger Curls [description]
- Old: Loads flexor digitorum superficialis, the second UCL protector and a spin and velocity link. Slow, 2 to 3 sets. Allow 12+ weeks before judging change.
- New: Strengthens the forearm muscles that bend your fingers. They help protect the inside of your elbow (the ulnar collateral ligament, or UCL) and help with spin and velocity. Curl slowly for 2 to 3 sets. Give it 12 or more weeks before judging whether it helped.

### imp_029 Ballistic Intent Isometric IR 90/90 [description]
- Old: 1 to 2 s all-out attempts against a strap or rack at 90/90 internal rotation. Keep volume low and log as arm-care volume. Option for in-season weeks with no room for I4 throwing.
- New: 1 to 2 second all-out pushes against a strap or rack with your arm at 90/90 (shoulder out to the side, elbow bent 90°), turning the arm inward. Keep volume low and log it as arm-care work. A good option for in-season weeks with no room for high-effort throwing.

### imp_041 Rapid Reversal Half Squat [description]
- Old: Gate G1. Load 10% or less, empty bar or light band. Reverse at end range as fast as possible, driving the return with the antagonist. 2 to 4 sets of 10 to 25 reps or 10 to 30 s. End the set when movement visibly slows.
- New: Needs your coach's clearance first. Load is 10% or less: an empty bar or a light band. Reverse direction at the bottom of the squat as fast as possible, using the muscles on the opposite side of the joint to drive the return. 2 to 4 sets of 10 to 25 reps or 10 to 30 seconds. End the set when movement visibly slows.

### imp_043 Rapid Reversal ER IR Tennis Ball [description]
- Old: Throwing shoulder at 90/90, tennis-ball load only. Gate T1, nothing within 48 h of a start. 2 to 4 sets of 10 to 25 reps. End the set when movement visibly slows. Counts as arm-care volume, not throws.
- New: Throwing shoulder at 90/90 (out to the side, elbow bent 90°), with a tennis ball as the only load. Needs your coach's clearance first, and do nothing within 48 hours of a start. Rotate the arm back and forward quickly for 2 to 4 sets of 10 to 25 reps. End the set when movement visibly slows. Counts as arm-care work, not throws.

### imp_047 Front Squat [description]
- Old: Gate G1 qualifying lift is bodyweight for 5 at RPE 8 or less. Strength standard is 1.6x bodyweight. Test 3 to 5 reps at RPE 8 and back-calculate (Epley). Prescribe by RPE, not percent.
- New: Prescribe by RPE (rate of perceived exertion, how hard the set feels out of 10), not by percent. Your coach clears you to start when you can front squat your bodyweight for 5 reps at RPE 8 or less. The strength standard is 1.6 times bodyweight. To test, do 3 to 5 reps at RPE 8 and estimate your one-rep max with the Epley formula.

### imp_050 Single Leg CMJ [description]
- Old: Both sides, report asymmetry %. 3 sets of 3 per side, full rest. Unilateral power test and drill. Single-leg plyo, gate G2.
- New: Both sides, and report the difference between the sides as a percent. 3 sets of 3 per side, full rest. Works as a one-leg power test and as a drill. It is a single-leg jump, so it needs your coach's clearance first.

### imp_051 Split Stance Altitude Landing [description]
- Old: Gate G3. Land in split stance and stick, start 6 to 12 in, progress to land-and-extend. Lead-leg braking. Video required. Counts under the KEAT cap of 40 contacts.
- New: Needs your coach's clearance first. Land in a split stance and stick it, starting from 6 to 12 in, then progress to landing and extending. Trains braking with the lead leg. Video required. Counts toward the limit of 40 landing contacts.

### imp_052 Lateral Bound to Stick [description]
- Old: Gate G2. Land in side-on stride position, pelvis slightly open and shoulders closed. 3 sets of 5 per side.
- New: Needs your coach's clearance first. Land in a side-on stride position with your pelvis slightly open and your shoulders closed. 3 sets of 5 per side.

### ex_090 Plate Pivot to Stick [description]
- Old: Hold a light plate close to the chest. Pivot through the feet and hips, then finish in a stable split stance and hold 2 to 3 seconds. Speed before load. 2 to 3 sets of 3 per side.
- New: Hold a light weight plate against your chest. Turn on your feet and hips, and finish in a steady split stance (one foot forward, one back). Hold the finish for 2 to 3 seconds without wobbling. Move fast first, and add weight later. 2 to 3 sets of 3 per side.


## 4. Things I was unsure about (please answer these)

1. **Descriptions for the new entries.** You gave drill descriptions for Ten Toes, Trace Throws and the six winter drills. For the other nine I did not know the technique, so each description says what the name says and ends with "to be confirmed by the coach" instead of inventing cues. Affected: imp_072 to imp_081 (except imp_081's is based on the Ten Toes description).
2. **What "chain" means** in Chain Walk-Through, Long Toss from Chain Position and Mound Work from Chain Position. I assumed it relates to the reverse-chaining drills. Their category and CNS are guesses.
3. **Category and CNS for** Hand Drop and Stick, Hip Bridge Reach and Rotate, and Ten Toes Long Toss (guesses, see the table).
4. **"Gate" wording.** The old text said things like "Gate T2" and "Gate G1". I replaced it with "Needs your coach's clearance first" (or "Only for athletes your coach has cleared"). The real gate rules in the engine (`lib/engine`) are untouched and still decide who can be assigned what. If V8 changes what a gate means, the wording needs another pass.
5. **Effort codes.** I read I3 as moderate effort, I4 as high effort and I5 as maximum effort. I3 and I4 are confirmed by the entry names; I5 is my assumption.
6. **KEAT.** Two descriptions mentioned a "KEAT cap of 40 contacts". I do not know what KEAT stands for, so the text now says "the limit of 40 landing contacts". The `keat` tag on those entries is unchanged.
7. **Heavy balls.** Football and softball are now named as heavy-ball options in the 6 oz Ball Throw entry only. The entry still says 6 oz, so confirm that is what you want. Other heavy-ball wording (Flecha: "foam javelin or football") was left as is.
8. **Med-ball ranges.** Step In Rotational Med Ball Throw says 3 to 4 kg for force and 1 to 2 kg for speed, which matches your ranges. **Step Behind Stride Med Ball Toss says 2 to 3 kg**, which falls between the light and heavy ranges. Left unchanged.
9. **Cable or pulley "throwing-pattern" entries.** I found no entry that is a cable or pulley *throw*. The closest are the cable D1/D2 arm-diagonal entries (ex_119 to ex_142, e.g. Cable D1 Repeated Contractions, Cable D2 Repeated Contractions, Alternating Cable D1/D2 Patterns), which are the solo PNF patterns added earlier. **I did not retire any of them.** Tell me if these are what you meant. Cable chops, rotations and Pallof presses used as trunk work stay.
10. **Lizard Crawl and anything labeled with Toren's name**: neither appears in the built-in library or anywhere else in the repo. If they exist, they are in the `custom_exercises` table, which I cannot see. To check, run this in the Supabase SQL editor: `select exercise_id, name from custom_exercises where name ilike '%lizard%' or name ilike '%toren%' or description ilike '%toren%';`
11. **Saved in-app edits can hide a rewrite.** If a description was edited in the app, the saved override wins over the library text. I cannot see overrides from here.
12. **phase_suitability** and most **target_adaptation** / **load_method** are empty. The old text never named a phase from your list (GPP, SPP, First Transition, Pre-Season, In-Season), and "velocity block" is not one of them. I filled only the clear ones: Front Squat (RPE), Trap Bar Jump (percent of bodyweight), Single-Arm Dead Hang (time), Hip Bridge Reach and Rotate (bodyweight), Finger Curls (target adaptation).
13. **Other documents still use the old names**: `docs/program-research/evidence-register.md` and `.csv` list "Moderate Long Toss" and use I3/I4. They are research notes, so I left them.

## 5. Descriptions flagged but not rewritten

These are over two sentences or use jargon (central nervous system load, ledger, RPE, isometric, eccentric, UCL, and similar). Entries I already rewrote are not repeated. The number is the sentence count. The most common issues: the "throw ledger" wording in the four med-ball entries (ex_024 to ex_027), "Phosphagen" in the sprint entries, and the long arm-care entries (imp_021 to imp_044) written in shorthand.

- ex_007 Single Leg RDL (3 sentences)
- ex_010 Kettlebell Swing (3 sentences)
- ex_024 Med Ball Scoop Toss (3 sentences; jargon: ledger)
- ex_025 Med Ball Rotational Chest Pass (4 sentences; jargon: ledger)
- ex_026 Med Ball Overhead Slam (4 sentences; jargon: ledger)
- ex_027 Med Ball Side Slam (3 sentences; jargon: ledger)
- ex_028 Landmine Rotational Press (3 sentences)
- ex_034 Pogo Hops (4 sentences)
- ex_035 30-Yard Sprint (3 sentences; jargon: Phosphagen)
- ex_040 Half-Kneeling Pallof Press (5 sentences)
- ex_042 Bear Crawl (3 sentences)
- ex_050 Dumbbell Pronation (3 sentences)
- ex_057 Scapular Wall Slide (3 sentences)
- ex_059 Hip 90/90 Stretch (3 sentences)
- ex_060 Thoracic Spine Rotation (3 sentences)
- ex_061 Worlds Greatest Stretch (5 sentences; jargon: flexor)
- ex_079 Overspeed Eccentric Drop (1 sentences; jargon: eccentric)
- imp_001 BC Standing Posture (4 sentences; jargon: CNS)
- imp_002 BC Straw Breathing (5 sentences)
- imp_003 BC Bar Series (4 sentences)
- imp_004 BC Board Balance (3 sentences)
- imp_005 BC Bowl Pelvic Control (3 sentences)
- imp_006 BC Bridge (3 sentences)
- imp_007 BC Feet Primer (3 sentences)
- imp_008 Single Leg Pitching Stance Hold (3 sentences)
- imp_017 Called Target Bullpen (4 sentences)
- imp_018 Variable Condition Flat Ground (3 sentences)
- imp_019 Miss Ellipse Test (4 sentences)
- imp_021 Side Lying ER Slow Lowering (4 sentences; jargon: Eccentric)
- imp_022 Diaphragmatic Breathing (3 sentences)
- imp_023 90/90 ER Hold (4 sentences; jargon: isometric)
- imp_024 Wrist Flexion Ulnar Deviation (4 sentences; jargon: flexor)
- imp_026 Pinch Hold (3 sentences)
- imp_027 Fast Pinch Efforts (3 sentences)
- imp_028 Band Finger Flexion Release Position (3 sentences)
- imp_030 Ballistic Intent Isometric Elbow Extension (3 sentences)
- imp_031 Ramp Up Isometric ER Layback (6 sentences; jargon: CNS)
- imp_032 Ramp Up Isometric IR Release Point (5 sentences)
- imp_033 Ramp Up Isometric Elbow Flexion (5 sentences)
- imp_034 Ramp Up Isometric Elbow Extension (5 sentences)
- imp_035 Banded Hip IR Push (3 sentences; jargon: isometric)
- imp_036 Lateral Lunge Hold (3 sentences; jargon: isometric)
- imp_037 Sliding Lateral Lunge (3 sentences)
- imp_038 Split Squat 90/90 Iso Hold (5 sentences)
- imp_039 Wall Sit Hold (4 sentences)
- imp_040 Lengthened Hamstring Hold (4 sentences)
- imp_042 Rapid Reversal Trunk Rotation (3 sentences)
- imp_044 Cross Education Fast Eccentric (4 sentences; jargon: eccentric)
- imp_045 Band Diagonal Chop (4 sentences)
- imp_046 Bird Dog (3 sentences)
- imp_048 Tempo Back Squat (3 sentences; jargon: eccentric)
- imp_049 Lead Leg Block Isometric (3 sentences; jargon: isometric)
- imp_053 Step In Rotational Med Ball Throw (5 sentences)
- imp_054 Step Behind Stride Med Ball Toss (5 sentences)
- imp_055 10-Yard Sprint (4 sentences; jargon: Phosphagen)
- imp_056 20-Yard Sprint (3 sentences; jargon: Phosphagen)
- imp_057 Sled Push (5 sentences; jargon: Phosphagen)
- imp_058 Lateral Sled Drag (3 sentences)
- imp_059 Rower Intervals (3 sentences)
- imp_060 Zone 2 Bike (3 sentences; jargon: CNS)
- imp_061 Zone 2 Row (2 sentences; jargon: CNS)
- imp_062 Zone 2 Run (2 sentences; jargon: CNS)
- imp_063 Pelvic Level Leg Lift Test (4 sentences)
- imp_064 Single Leg Stance Eyes Closed (3 sentences)
- imp_065 Breath Hold After Exhale (3 sentences)
- imp_066 Back Bridge Depth Screen (4 sentences)
- imp_067 Active vs Passive Shoulder ER IR Gap (3 sentences)
- imp_068 Pogo Hop Contact Time Screen (3 sentences)
- imp_069 Passive ER Inclinometer Check (3 sentences)
- imp_071 Systematic Desensitization (3 sentences)
- ex_080 Dumbbell Wrist Flexion (3 sentences)
- ex_082 Dumbbell Ulnar Deviation (3 sentences)
- ex_083 Farmer Carry (3 sentences)
- ex_084 Plate Pinch Carry (4 sentences)
- ex_085 Skater Stick (4 sentences)
- ex_086 Drop and Stick (4 sentences)
- ex_087 Hop and Stick (3 sentences)
- ex_088 Eccentric RDL (3 sentences; jargon: RPE)
- ex_089 Eccentric Lunge (3 sentences; jargon: RPE)
- ex_091 Walking Lunge with Rotation (4 sentences)
- ex_092 Quadruped Thoracic Rotation (4 sentences)
- ex_093 Ankle Knee-to-Wall Mobilization (3 sentences)
- ex_094 90/90 Hip Transitions (3 sentences)
- ex_095 Adductor Rockback (4 sentences)
- ex_096 Scapular Push-Up (3 sentences)
- ex_097 A-March (3 sentences)
- ex_098 A-Skip (4 sentences)
- ex_101 Split-Stance Cable Rotation (4 sentences)
- ex_102 Single-Leg Balance with Trunk Rotation (3 sentences)
- ex_103 Half-Kneeling Cable Rotation (4 sentences)
- ex_104 Suitcase Carry (4 sentences)
- ex_105 Step-Up (3 sentences)
- ex_106 Quadruped Crawl (3 sentences)
- ex_107 Active Straight Leg Raise (3 sentences)
- ex_108 Hamstring Sweep (3 sentences)
- ex_109 Half-Kneeling Hip Flexor Stretch (3 sentences)
- ex_110 Cossack Squat (3 sentences)
- ex_111 Loaded Ankle Dorsiflexion (3 sentences)
- ex_112 Open Book Thoracic Rotation (3 sentences)
- ex_113 Shoulder CARs (3 sentences)
- ex_114 Cossack Squat with Reach (4 sentences)
- ex_115 Lateral Lunge with Overhead Reach (3 sentences)
- ex_117 Quadruped Rotation with Reach (3 sentences)
- ex_118 Standing Hip Hinge with Rotation (3 sentences)
- ex_119 Standing D1 Flexion Pattern (6 sentences)
- ex_120 Standing D1 Extension Pattern (5 sentences)
- ex_121 Standing D2 Flexion Pattern (5 sentences)
- ex_122 Standing D2 Extension Pattern (5 sentences)
- ex_123 Bilateral Cable Crossover with Rotation (5 sentences)
- ex_124 Diagonal Dumbbell Raise (4 sentences)
- ex_125 Cable D1 Repeated Contractions (5 sentences)
- ex_126 Cable D2 Repeated Contractions (5 sentences)
- ex_127 Unloaded D1 Pattern to Resisted D1 (5 sentences)
- ex_128 Unloaded D2 Pattern to Resisted D2 (5 sentences)
- ex_129 Controlled Shoulder Diagonal Progression (4 sentences)
- ex_130 Alternating Cable D1/D2 Patterns (5 sentences)
- ex_131 Alternating Cable Flexion and Extension (5 sentences)
- ex_132 Cable Diagonal with End-Range Hold (6 sentences; jargon: PNF)
- ex_133 Half-Kneeling Cable Rotation with Hold (6 sentences; jargon: PNF)
- ex_134 Pallof Press Hold (7 sentences; jargon: PNF)
- ex_135 Split-Stance Anti-Rotation Hold (7 sentences; jargon: PNF)
- ex_136 Self-Resisted Hamstring Contract-Relax (5 sentences; jargon: PNF)
- ex_137 Self-Resisted Hip Flexor Hold-Relax (5 sentences; jargon: PNF)
- ex_138 Self-Resisted Shoulder Hold-Relax (4 sentences; jargon: PNF)
- ex_139 Self-Resisted Hamstring SRHR Adaptation (4 sentences; jargon: PNF)
- ex_140 Standing Cable Crossover with Shoulder Rotation (5 sentences)
- ex_141 Standing Cable D1/D2 Patterns (5 sentences)
- ex_142 Half-Kneeling Cable Diagonal (5 sentences)
- ex_143 Turkish Get-Up (3 sentences)
- ex_144 Half-Kneeling to Standing Transition (3 sentences)
- ex_145 Single-Leg Balance with Reach (3 sentences)

## 6. Checks

- Typecheck: pass. Tests: `npm test` all pass (188; 18 are new in `lib/exerciseLibrary.test.ts`). Build: compiles. Lint on `app/coach/page.tsx`: 87 errors, same as `main`; no errors in the new library files.
- **Ten sample paste lines** (in the test file) all resolve as expected: a normal entry, the renamed one by its old name, by its new name and in different capitals, the retired one (recognised and refused with the retired message), two new ones, a winter drill, a made-up name ("not in library"), and a bad category.
- Other tests in the file: every id is unique; no name or older name is used twice; every category and CNS value is valid; **no live name or description contains gate wording, an I-code or "Toren"**; every entry you asked for exists; the six winter drills mention winter.
- The CSV/JSON exporter was edited to read the new file but not run (needs the database key). The markdown generator was run.
- Not pushed. Not merged. Not applied to the live database (nothing here touches it).

## 7. Update: nine placeholder entries cut

At the coach's request, these nine entries were **removed** (not retired) from `lib/exerciseLibrary.ts`: Landmine IR Slow Lowering, Half-Kneeling Row Slow Lowering, Hand Drop and Stick, Single-Arm Dead Hang, Hip Bridge Reach and Rotate, Overcoming Isometric Wrist Series, Chain Walk-Through (Dry), Long Toss from Chain Position, Mound Work from Chain Position (imp_072 to imp_080). They were live for only a short time before the cut. If a program was built with one of them in that window, its saved copy still shows the name, but the paste import will no longer find it.

Confirmed by the coach and kept as written: **Ten Toes** ("a stationary throw: your feet stay in place") and **Ten Toes Long Toss**. The "to be confirmed" wording was removed from Ten Toes Long Toss.

The unsure items in section 4 that were about those nine entries (1, 2 and 3) no longer apply. The library now has 259 entries: 254 live and 5 retired.

## 8. Update: coach's list of edits (branch `library-cut-nine`)

**Description changed**: POW Walks ("Walking with the arms held up at 90 degrees, elbows at shoulder height, 3 min total time.").

**Retired (hidden from pickers and the export; the paste import still recognises the name and says it is retired)**: Roll-In Throws, Flecha Javelin Throw, Turbo Javelin Throw, Variable Condition Flat Ground, Landmine Push Jerk, Barbell Back Squat, Band Finger Flexion Release Position.

**Already cut earlier, nothing more to do**: Landmine IR Slow Lowering, Overcoming Isometric Wrist Series.

**Renamed** (the old name still resolves unless noted):
| Old | New | Notes |
|---|---|---|
| Single Leg Pitching Stance Hold | Single Leg Stance Hold | |
| On-Line Flat Ground | On-Line Long Toss | Description now says 120-180 feet max |
| Band Overhead Press for Speed | Barbell Overhead Press for Speed | Description and equipment tier changed to match (barbell, E1) |
| Band-Resisted Squat Jump | Barbell Squat Jump | Description and equipment tier changed to match (barbell, E1) |
| Overspeed Eccentric Drop | Altitude Drops | Description unchanged |
| Lead Leg Block Isometric | Overcoming Isometric Lunge | Description unchanged |
| Bodyweight Split Squat | Split Squat | |
| Bodyweight Single Leg RDL | (merged into) Single Leg RDL | A "Single Leg RDL" already existed, so the bodyweight entry was removed and its name kept as an old name of the existing one |
| Tempo Back Squat | Tempo Front Squat | **No old-name alias**, so an old pasted "Tempo Back Squat" is reported as not in the library rather than silently becoming a front squat |
| Finger Curls | Plate Pinches | **No old-name alias.** Description rewritten from the name only: "Pinch one or two smooth weight plates together between your fingers and thumb and hold." |
| Hand Drop and Stick | Upper Body Altitude Drop | Re-added after being cut. Description: "Upper body altitude drop. Hold the bottom portion (the landing) for 6 to 8 seconds." Speed/Power, Moderate CNS (guess) |
| Mound Work from Chain Position | Mound Work Reverse Chaining | Re-added after being cut. Description: "Start at the release point and work the entire throw in reverse. Then come set, and execute a throw from the stretch position." Throwing, High CNS (guess) |

**Open items**: Plate Pinches overlaps with Pinch Hold and Plate Pinch Carry. Category and CNS for Upper Body Altitude Drop and Mound Work Reverse Chaining are guesses. Altitude Drops and Altitude Landing are now close in name. The library now has 248 live exercises.

Checks: typecheck pass, 195 tests pass, build compiles. Not merged.

## 9. Update: two more cuts, eight entries added from the V8 document

**Cut** (removed outright): Hand Drop and Stick (which had become Upper Body Altitude Drop) and Mound Work from Chain Position (which had become Mound Work Reverse Chaining). Both old and new names no longer resolve.

**Added** (imp_082 to imp_089), with doses and wording taken from `Salzman_Training_Principles_V8.md` (sections 3.6 and 3.7):

| Name | Category | CNS | Source |
|---|---|---|---|
| Rapid Reps | Pre-Throwing | Low | Described in the V8 document |
| Rebounds | Pre-Throwing | Low | Described in the V8 document |
| Skin The Cat | Accessory | Low | Described in the V8 document |
| Dumbbell ER | Accessory | Low | **Technique not given**; standard dumbbell external rotation written from the name. Old-name lookup: Dumbbell External Rotation |
| Prone Y Iso | Accessory | Low | Time from the V8 document; position from the name |
| Biceps Curl Iso | Accessory | Low | Time from the V8 document; position from the name |
| Bent-Arm Plank Iso | Accessory | Low | Time from the V8 document; "elbows bent" from the name |
| 90/90 Breathing | Pre-Throwing | Low | Purpose from the V8 document; position is the standard 90/90 breathing setup |

**Conflict to resolve.** `Salzman_Training_Principles_V8.md` (Part 4 and sections 3.6 and 3.7) and `Salzman_Throwing_Program_V8.md` still tell Claude to use names that are no longer in the library: Landmine IR Slow Lowering, Half-Kneeling Row Slow Lowering, Hand Drop and Stick, Single-Arm Dead Hang, Hip Bridge Reach and Rotate, Overcoming Isometric Wrist Series, Chain Walk-Through (Dry), Long Toss from Chain Position, Mound Work from Chain Position. A program built to those documents will have lines the import skips as "Not in library" until either the library or the documents change. The V8 documents describe most of these in enough detail to write the library entries.

Checks: typecheck pass, 197 tests pass, build compiles.
