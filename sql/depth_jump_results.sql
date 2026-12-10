-- Saved results from the Depth Jump tool (Tests & Benchmarks tab).
-- NOT run automatically. Run it yourself in the Supabase SQL Editor. It only adds one new table.
--
-- RSI here = jump height (metres) / ground contact time (seconds). It is a different number from the
-- Hop Test's RSI (flight / contact) and the CMJ's RSI-Modified, so it lives in its own table.
--
-- Who can do what: an athlete reads, adds and deletes their own rows; the coach can do all of it for
-- every athlete. Running it twice is safe.

create table if not exists depth_jump_results (
  id uuid primary key default gen_random_uuid(),
  pitcher_id uuid not null references profiles(id),
  test_date date not null default current_date,
  fps integer not null,
  box_height_in double precision,
  contact_sec double precision not null,
  flight_sec double precision not null,
  jump_height_in double precision not null,
  rsi_m_per_s double precision not null,
  created_at timestamptz not null default now()
);

alter table depth_jump_results enable row level security;

drop policy if exists "depth_jump_results own or coach select" on depth_jump_results;
drop policy if exists "depth_jump_results own or coach insert" on depth_jump_results;
drop policy if exists "depth_jump_results own or coach delete" on depth_jump_results;

create policy "depth_jump_results own or coach select" on depth_jump_results
  for select to authenticated
  using (pitcher_id = auth.uid() or exists (select 1 from profiles where id = auth.uid() and role = 'coach'));

create policy "depth_jump_results own or coach insert" on depth_jump_results
  for insert to authenticated
  with check (pitcher_id = auth.uid() or exists (select 1 from profiles where id = auth.uid() and role = 'coach'));

create policy "depth_jump_results own or coach delete" on depth_jump_results
  for delete to authenticated
  using (pitcher_id = auth.uid() or exists (select 1 from profiles where id = auth.uid() and role = 'coach'));
