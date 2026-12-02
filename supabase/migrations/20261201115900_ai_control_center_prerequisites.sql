/*
  Compatibility prerequisite for the immutable AI Control Center migrations.

  The production-42 schema can contain the historical ai_models table without
  updated_at. The following 20261201120000 migration grants and maintains that
  column. Add it here instead of changing a migration already applied to the
  persistent QA databases.

  This migration is deliberately additive and idempotent. On QA databases
  where updated_at already exists it is a no-op and preserves every value,
  default, trigger and grant.
*/

alter table public.ai_models
  add column if not exists updated_at timestamptz not null default now();
