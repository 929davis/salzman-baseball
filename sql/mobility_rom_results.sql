-- Saved results from the video Mobility Range tool (Tests & Benchmarks tab).
-- NOT run automatically. Run it yourself in the Supabase SQL Editor. It only adds one new table.
--
-- One row per saved measurement: which screen (matches the mobility_screens column names), which
-- movement and side, the angle the tool read, how far the torso leaned, the Pass / Limited / Fail the
-- person chose, and a small pose (12 joints) so the next test can draw this one as a ghost outline.
-- No video and no photo is stored.
--
-- Who can do what: an athlete reads, adds and deletes their own rows; the coach can do all of it for
-- every athlete. Running it twice is safe.

create table if not exists mobility_rom_results (
  id uuid primary key default gen_random_uuid(),
  pitcher_id uuid not null references profiles(id),
  test_date date not null default current_date,
  screen_key text not null,
  movement_key text not null,
  side text not null check (side in ('left','right')),
  angle_deg double precision not null,
  held boolean not null default false,
  trunk_shift_deg double precision,
  rating text check (rating in ('Pass','Limited','Fail')),
  pose jsonb,
  created_at timestamptz not null default now()
);

create index if not exists mobility_rom_results_lookup
  on mobility_rom_results (pitcher_id, screen_key, movement_key, side, created_at desc);

alter table mobility_rom_results enable row level security;

drop policy if exists "mobility_rom_results own or coach select" on mobility_rom_results;
drop policy if exists "mobility_rom_results own or coach insert" on mobility_rom_results;
drop policy if exists "mobility_rom_results own or coach delete" on mobility_rom_results;

create policy "mobility_rom_results own or coach select" on mobility_rom_results
  for select to authenticated
  using (pitcher_id = auth.uid() or exists (select 1 from profiles where id = auth.uid() and role = 'coach'));

create policy "mobility_rom_results own or coach insert" on mobility_rom_results
  for insert to authenticated
  with check (pitcher_id = auth.uid() or exists (select 1 from profiles where id = auth.uid() and role = 'coach'));

create policy "mobility_rom_results own or coach delete" on mobility_rom_results
  for delete to authenticated
  using (pitcher_id = auth.uid() or exists (select 1 from profiles where id = auth.uid() and role = 'coach'));
