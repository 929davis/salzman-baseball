-- Records when each athlete last opened their dashboard, so the coach's "Last login" tab can show it.
-- NOT run automatically. Run it yourself in the Supabase SQL Editor. It only creates one new
-- table; it does not change or delete anything that already exists.
--
-- Why a new table instead of Supabase's own "last sign in" time: athletes stay signed in on their
-- phones for weeks, so the built-in time only moves when they actually type a password. This
-- records every time they open the app, which is what "last logged in" means in practice.
--
-- Who can do what (same pattern as the other athlete tables):
--   an athlete can write and read only their own row; the coach can read every row.
-- Running it twice is safe.

create table if not exists athlete_last_seen (
  pitcher_id uuid primary key references profiles(id),
  last_seen_at timestamptz not null default now()
);

alter table athlete_last_seen enable row level security;

drop policy if exists "athlete_last_seen own or coach select" on athlete_last_seen;
drop policy if exists "athlete_last_seen own insert" on athlete_last_seen;
drop policy if exists "athlete_last_seen own update" on athlete_last_seen;

create policy "athlete_last_seen own or coach select" on athlete_last_seen
  for select to authenticated
  using (pitcher_id = auth.uid() or exists (select 1 from profiles where id = auth.uid() and role = 'coach'));

create policy "athlete_last_seen own insert" on athlete_last_seen
  for insert to authenticated
  with check (pitcher_id = auth.uid());

create policy "athlete_last_seen own update" on athlete_last_seen
  for update to authenticated
  using (pitcher_id = auth.uid())
  with check (pitcher_id = auth.uid());
