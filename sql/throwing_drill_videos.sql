-- Attaches the coach's drill demonstration videos to the throwing drills. NOT run automatically.
-- Run it yourself in the Supabase SQL Editor. It only adds or updates rows in exercise_videos
-- (the same table the coach page writes to when you paste a video link on an exercise).
-- Running it twice is safe: an existing link for a drill is replaced with the one below.
--
-- Drill -> id used in the exercise list:
--   td_001 Two Knee Throw       td_002 One Knee Throw       td_003 Rocker Drill
--   td_005 Split Stance Throw   td_006 Walk Away Throw      td_007 Toss Up Throw
--   td_008 Forward Hop Throw    td_021 Anterior Hop Throw   td_022 Posterior Hop Throw
--   td_012 Toss Up with Leg Lift  td_017 Walking Windup     td_020 Drop Step Throw
--   td_029 Ten Toes (new)       td_030 Trace Throws (new)
--
-- The three hop videos were matched in the order you listed them: forward, anterior, posterior.
-- If any are swapped, edit the three hop lines below before running.

insert into exercise_videos (exercise_id, video_url) values
  ('td_029', 'https://www.youtube.com/watch?v=Xc_c17Ji5b0'),
  ('td_002', 'https://www.youtube.com/watch?v=g9g-VAI1KO4'),
  ('td_001', 'https://www.youtube.com/watch?v=ykbnzPTbDuI'),
  ('td_008', 'https://www.youtube.com/watch?v=4FVb5OlBt9k'),
  ('td_021', 'https://www.youtube.com/watch?v=4JHy0dFWqAs'),
  ('td_022', 'https://www.youtube.com/watch?v=A1m3Wug9QR8'),
  ('td_012', 'https://www.youtube.com/watch?v=GWc5SyhQWsM'),
  ('td_005', 'https://www.youtube.com/watch?v=KuABZZAWL4o'),
  ('td_017', 'https://www.youtube.com/watch?v=M_5PBXfLAuU'),
  ('td_007', 'https://www.youtube.com/watch?v=VsNSfUhMNcc'),
  ('td_030', 'https://www.youtube.com/watch?v=O4jbDGmxeMw'),
  ('td_020', 'https://www.youtube.com/watch?v=fIxSuzmDEjU'),
  ('td_003', 'https://www.youtube.com/watch?v=kDLF_fClvMY'),
  ('td_006', 'https://www.youtube.com/watch?v=UMeYM4IGUaA'),
  ('td_031', 'https://www.youtube.com/shorts/kWZ_zczreww'),
  ('td_032', 'https://www.youtube.com/shorts/BXbUe8bHap8'),
  ('td_033', 'https://www.youtube.com/shorts/9b7v8kvvKL0'),
  ('td_034', 'https://www.youtube.com/shorts/qCvo_M7ihno'),
  ('td_035', 'https://www.youtube.com/shorts/M1rJJ_7Q_Ik'),
  ('td_036', 'https://www.youtube.com/shorts/4HuVeVFp1oU')
on conflict (exercise_id) do update set video_url = excluded.video_url;
