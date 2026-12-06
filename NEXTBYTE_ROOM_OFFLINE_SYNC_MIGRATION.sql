-- NEXTBYTE Study Rooms offline outbox idempotency support.
-- Apply only after the base Study Rooms schema and corrected V41 migration.
-- Existing rows are preserved; NULL mutation IDs do not collide in PostgreSQL.
begin;
do $$
begin
  if to_regclass('public.study_room_messages') is null then
    raise exception 'Missing public.study_room_messages. Apply the existing Study Rooms schema first.';
  end if;
  if to_regclass('public.study_room_board_events') is null then
    raise exception 'Missing public.study_room_board_events. Apply NEXTBYTE_V41_PROFILE_AND_WHITEBOARD_EVENTS_MIGRATION.sql first.';
  end if;
end
$$;
alter table public.study_room_messages add column if not exists client_mutation_id uuid;
alter table public.study_room_board_events add column if not exists client_mutation_id uuid;
create unique index if not exists study_room_messages_user_client_mutation_uidx
  on public.study_room_messages (user_id, client_mutation_id);
create unique index if not exists study_room_board_events_user_client_mutation_uidx
  on public.study_room_board_events (user_id, client_mutation_id);
comment on column public.study_room_messages.client_mutation_id is
  'Optional client-generated idempotency key for offline queued room messages and file metadata.';
comment on column public.study_room_board_events.client_mutation_id is
  'Optional client-generated idempotency key for offline queued whiteboard events.';
commit;

-- Read-only verification:
-- select table_name, column_name, data_type from information_schema.columns
-- where table_schema='public'
--   and table_name in ('study_room_messages','study_room_board_events')
--   and column_name='client_mutation_id';
-- select indexname, indexdef from pg_indexes
-- where schemaname='public'
--   and indexname in ('study_room_messages_user_client_mutation_uidx',
--                     'study_room_board_events_user_client_mutation_uidx');
