-- Optional: lets each weekly program remember which week of a multi-week block it is
-- ("Week 2 of 4") and which phase ("Accumulation"). NOT run automatically. Run it in the Supabase
-- SQL Editor yourself if you want the Week/Phase label to show on both the coach and athlete pages.
--
-- Safe: adds four empty, optional columns to `programs`. Existing rows get nulls and look exactly as
-- before. It changes no data and no permissions. If you never run it, a 4-week import still
-- fills in all four weeks; only the Week/Phase label is missing.

alter table programs
  add column if not exists block_name   text,
  add column if not exists block_week   smallint,
  add column if not exists block_length smallint,
  add column if not exists phase        text;

alter table programs
  add constraint programs_block_week_valid
  check (block_week is null or (block_length is not null and block_week between 1 and block_length));
