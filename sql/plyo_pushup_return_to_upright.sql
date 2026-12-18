-- NOT RUN AUTOMATICALLY. Review, then paste into the Supabase SQL editor yourself.
--
-- Adds the optional "Return to Upright" timestamp to the Plyometric Push-Up, matching the CMJ
-- (see sql/cmj_phase_timestamps.sql). Both columns are nullable, so existing rows and tests saved
-- without this field are unaffected and need no backfill.
--
-- Run this BEFORE saving a push-up test that has a Return to Upright time. The app only sends these
-- columns when that field is filled in, so saves without it keep working either way.
--
-- Covers: schema only (two new columns). No policy changes; the existing row-level-security
-- policies on plyo_pushup_assessments apply to the new columns as they are.

begin;

alter table plyo_pushup_assessments
  add column if not exists upright_frame integer,
  add column if not exists return_to_upright_sec double precision;

comment on column plyo_pushup_assessments.upright_frame is 'Video frame when the athlete is back upright after the final landing. Optional.';
comment on column plyo_pushup_assessments.return_to_upright_sec is 'Timing-only: upright_frame - final_contact_frame, in seconds.';

commit;

-- ROLLBACK (deletes any Return to Upright values already saved):
-- begin;
-- alter table plyo_pushup_assessments drop column if exists upright_frame, drop column if exists return_to_upright_sec;
-- commit;
