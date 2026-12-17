-- NOT RUN AUTOMATICALLY. Review, then paste into the Supabase SQL editor yourself.
--
-- Problem: public.handle_new_user() (the auth.users -> profiles trigger function, which lives only in
-- the Supabase dashboard, not in this repo) set role from the sign-up metadata:
--     coalesce(new.raw_user_meta_data->>'role', 'pitcher')
-- The sign-up form's metadata is controlled by whoever makes the request, so a direct call to the
-- Supabase auth API with {"data": {"role": "coach"}} created a COACH account.
--
-- Fix: every new account is a pitcher, whatever the metadata says. A coach is created only by a manual
-- UPDATE (see the last section). The trigger itself is not touched: CREATE OR REPLACE FUNCTION keeps the
-- existing trigger attached to the same function name.
--
-- Also added: "set search_path = public" on the function. It is SECURITY DEFINER, and without a fixed
-- search_path a definer function can be tricked into resolving names from another schema.
--
-- Covers: INSERT of the profiles row at sign-up only. Existing profile rows are NOT changed by this file.

begin;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    'pitcher'  -- never read from metadata; promote a coach with a manual UPDATE
  )
  on conflict (id) do nothing;
  return new;
end;
$function$;

commit;

-- ---------------------------------------------------------------------------------------------
-- Making a coach (run by hand, as the project owner, in the SQL editor):
--     update public.profiles set role = 'coach' where email = 'coach@example.com';
--
-- ---------------------------------------------------------------------------------------------
-- Read-only checks to run BEFORE and AFTER (they change nothing):
--
-- 1. Is anyone already a coach who should not be?
--     select id, email, full_name, role, created_at from public.profiles where role = 'coach';
--
-- 2. Can a signed-in user edit their own role? (Change Set 2 covers profiles policies. Look for any
--    UPDATE or ALL policy that is not coach-only; if one lets a user update their own row, they could
--    set role = 'coach' after signing up, which would bypass this fix.)
--     select policyname, cmd, roles, qual, with_check from pg_policies where tablename = 'profiles';
--
-- 3. Test after applying: sign up a throwaway account with role:'coach' in the metadata and confirm
--    select role from profiles where email = '<that email>'  returns 'pitcher'.
--
-- ---------------------------------------------------------------------------------------------
-- ROLLBACK (restores the exact function you pasted; this REOPENS the hole):
--
-- begin;
-- create or replace function public.handle_new_user()
-- returns trigger
-- language plpgsql
-- security definer
-- as $function$
-- begin
--   insert into public.profiles (id, email, full_name, role)
--   values (
--     new.id,
--     new.email,
--     coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
--     coalesce(new.raw_user_meta_data->>'role', 'pitcher')
--   )
--   on conflict (id) do nothing;
--   return new;
-- end;
-- $function$;
-- commit;
