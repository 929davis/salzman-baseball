-- NOT RUN AUTOMATICALLY. Review, then paste into the Supabase SQL editor yourself.
--
-- Stores the timing-based force estimates and the provisional velocity estimate with each plyo push-up
-- test, so they can be refit later against radar velocity (see lib/pushupVelocity.ts). All columns are
-- nullable: existing rows and tests saved without a body weight or a Bottom marker are unaffected.
--
-- The app sends these columns only when an estimate was actually calculated, so saves keep working before
-- this file is run. Saves that include an estimate will fail until it is.
--
-- This is separate from sql/plyo_pushup_return_to_upright.sql (independent; run either, in any order).
-- Covers: schema only. No policy changes; existing row-level-security policies on the table apply as is.

begin;

alter table plyo_pushup_assessments
  add column if not exists est_body_weight_lb numeric,
  add column if not exists est_hand_load_fraction numeric,
  add column if not exists est_avg_takeoff_force_n double precision,
  add column if not exists est_avg_landing_force_n double precision,
  add column if not exists est_velocity_mph double precision,
  add column if not exists est_model_version text;

comment on column plyo_pushup_assessments.est_avg_takeoff_force_n is 'ESTIMATE from timing (impulse-momentum), average vertical hand force in the propulsion phase. Not a force-plate peak.';
comment on column plyo_pushup_assessments.est_avg_landing_force_n is 'ESTIMATE from timing, average vertical hand force in the landing/lowering phase. Not a force-plate peak.';
comment on column plyo_pushup_assessments.est_velocity_mph is 'Provisional, low-confidence velocity estimate from lib/pushupVelocity.ts. Separate from the CMJ estimate.';

commit;

-- ROLLBACK (deletes the saved estimates):
-- begin;
-- alter table plyo_pushup_assessments
--   drop column if exists est_body_weight_lb, drop column if exists est_hand_load_fraction,
--   drop column if exists est_avg_takeoff_force_n, drop column if exists est_avg_landing_force_n,
--   drop column if exists est_velocity_mph, drop column if exists est_model_version;
-- commit;
