-- NEXTBYTE V44 additive repair for whiteboard policy recursion, room creation
-- policy overlap, and offline mutation idempotency.
--
-- Review against the live schema and test in staging before production.
-- This migration preserves existing application rows and does not drop unknown
-- policies, change Storage buckets, or alter user/workspace records.

begin;

do $$
begin
  if to_regclass('public.study_rooms') is null
     or to_regclass('public.study_room_members') is null
     or to_regclass('public.study_room_messages') is null
     or to_regclass('public.study_room_boards') is null
     or to_regclass('public.study_room_board_events') is null then
    raise exception 'Missing one or more NEXTBYTE room tables. Required: study_rooms, study_room_members, study_room_messages, study_room_boards, and study_room_board_events.';
  end if;

  if to_regprocedure('public.is_study_room_member(uuid)') is null
     or to_regprocedure('public.is_study_room_owner(uuid)') is null then
    raise exception 'Missing required room authorization helpers public.is_study_room_member(uuid) or public.is_study_room_owner(uuid).';
  end if;

  if not exists (
    select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'auth'
       and p.proname = 'uid'
       and pg_get_function_identity_arguments(p.oid) = ''
       and pg_get_function_result(p.oid) = 'uuid'
  ) or (
    select count(*) from pg_roles where rolname in ('anon', 'authenticated')
  ) <> 2 then
    raise exception 'Missing required Supabase auth.uid() -> uuid function or anon/authenticated roles.';
  end if;

  if not exists (
    select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = 'is_study_room_member'
       and pg_get_function_identity_arguments(p.oid) = 'uuid'
       and pg_get_function_result(p.oid) = 'boolean'
       and p.prosecdef
       and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=""%'
       and regexp_replace(
         regexp_replace(lower(btrim(p.prosrc)), '[[:space:]]+', ' ', 'g'),
         ';$', ''
       ) = 'select (select auth.uid()) is not null and exists ( select 1 from public.study_room_members m join public.study_rooms r on r.id = m.room_id where m.room_id = p_room_id and m.user_id = (select auth.uid()) and (r.room_type = ''public'' or r.owner_id = (select auth.uid())) )'
  ) or not exists (
    select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = 'is_study_room_owner'
       and pg_get_function_identity_arguments(p.oid) = 'uuid'
       and pg_get_function_result(p.oid) = 'boolean'
       and p.prosecdef
       and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=""%'
       and regexp_replace(
         regexp_replace(lower(btrim(p.prosrc)), '[[:space:]]+', ' ', 'g'),
         ';$', ''
       ) = 'select (select auth.uid()) is not null and exists ( select 1 from public.study_rooms r where r.id = p_room_id and r.owner_id = (select auth.uid()) )'
  ) then
    raise exception 'Room authorization helpers do not match the expected SECURITY DEFINER (uuid) -> boolean definitions, including empty search_path and owner/private-room restrictions.';
  end if;

  if not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_rooms'
       and column_name = 'id' and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_members'
       and column_name = 'room_id' and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_members'
       and column_name = 'user_id' and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_messages'
       and column_name = 'user_id' and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_messages'
       and column_name = 'room_id' and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_messages'
       and column_name = 'id' and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_messages'
       and column_name = 'body' and data_type = 'text'
  ) then
    raise exception 'Missing required study_room_members or study_room_messages columns or expected UUID/text data types.';
  end if;

  if not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_rooms'
       and column_name = 'owner_id' and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_rooms'
       and column_name = 'room_type'
        and data_type = 'text'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_rooms'
       and column_name = 'is_discoverable'
       and data_type = 'boolean'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_rooms'
       and column_name = 'invite_code'
       and data_type = 'text'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_rooms'
       and column_name = 'max_capacity'
       and data_type = 'integer'
  ) then
    raise exception 'Missing required study_rooms columns or expected UUID/text/boolean/integer data types. Apply/review the existing visibility migration first.';
  end if;

  if not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_boards'
       and column_name = 'id' and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_boards'
       and column_name = 'room_id' and data_type = 'uuid'
  ) then
    raise exception 'Missing required UUID columns on study_room_boards.';
  end if;

  if not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_board_events'
       and column_name = 'id' and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_board_events'
       and column_name = 'room_id' and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_board_events'
       and column_name = 'board_id' and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_board_events'
       and column_name = 'user_id' and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_board_events'
       and column_name = 'event_type' and data_type = 'text'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_board_events'
       and column_name = 'event_data' and udt_name = 'jsonb'
  ) then
    raise exception 'Missing required columns on study_room_board_events (id, room_id, board_id, user_id, event_type, event_data).';
  end if;

  if exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name in ('study_room_messages', 'study_room_board_events')
       and column_name = 'client_mutation_id'
       and data_type <> 'uuid'
  ) then
    raise exception 'Existing client_mutation_id columns must use UUID on study_room_messages and study_room_board_events.';
  end if;

  if exists (
    select 1
      from (values
        ('study_room_messages', 'study_room_messages_user_client_mutation_uidx'),
        ('study_room_board_events', 'study_room_board_events_user_client_mutation_uidx')
      ) as required(table_name, index_name)
      join pg_class idx on idx.relname = required.index_name
      join pg_namespace idx_schema on idx_schema.oid = idx.relnamespace
     where idx_schema.nspname = 'public'
       and not exists (
         select 1
           from pg_index i
          where i.indexrelid = idx.oid
            and i.indrelid = to_regclass('public.' || required.table_name)
            and i.indisunique
            and i.indisvalid
            and i.indisready
            and i.indpred is null
            and i.indnkeyatts = 2
            and i.indnatts = 2
            and i.indkey[0] = (
              select a.attnum
                from pg_attribute a
               where a.attrelid = i.indrelid
                 and a.attname = 'user_id'
                 and not a.attisdropped
            )
            and i.indkey[1] = (
              select a.attnum
                from pg_attribute a
               where a.attrelid = i.indrelid
                 and a.attname = 'client_mutation_id'
                 and not a.attisdropped
            )
       )
  ) then
    raise exception 'An existing idempotency index name does not match its required valid unique (user_id, client_mutation_id) definition.';
  end if;

  if not exists (
    select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = 'study_rooms'
       and c.relrowsecurity
  ) or not exists (
    select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = 'study_room_members'
       and c.relrowsecurity
  ) or not exists (
    select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = 'study_room_messages'
       and c.relrowsecurity
  ) or not exists (
    select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = 'study_room_boards'
       and c.relrowsecurity
  ) or not exists (
    select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = 'study_room_board_events'
       and c.relrowsecurity
  ) then
    raise exception 'RLS must be enabled on all NEXTBYTE room, message, board, member, and event tables before V44.';
  end if;

  if exists (
    select 1
      from pg_policies
     where schemaname = 'public'
       and tablename = 'study_room_board_events'
       and cmd in ('INSERT', 'ALL')
       and policyname not in (
         'NEXTBYTE members append own whiteboard events',
         'NEXTBYTE enforce whiteboard event validation V44'
       )
  ) then
    raise exception 'Unexpected INSERT/ALL policy exists on study_room_board_events. Review every live policy for recursive event-table access and remove or safely rewrite it before applying V44.';
  end if;

  if not exists (
    select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_roles r on r.oid = c.relowner
     where n.nspname = 'public'
       and c.relname = 'study_room_board_events'
       and (
         r.rolbypassrls
         or r.rolsuper
         or (r.rolname = current_user and not c.relforcerowsecurity)
       )
  ) and not exists (
    select 1 from pg_roles where rolname = current_user and rolbypassrls
  ) then
    raise exception 'The migration role cannot own a SECURITY DEFINER validator that bypasses event-table RLS. Use a reviewed owner with BYPASSRLS or table-owner privileges and do not enable FORCE ROW LEVEL SECURITY.';
  end if;
end;
$$;

alter table public.study_room_messages
  add column if not exists client_mutation_id uuid;
alter table public.study_room_board_events
  add column if not exists client_mutation_id uuid;

do $$
begin
  if exists (
    select 1
      from public.study_room_messages
     where client_mutation_id is not null
     group by user_id, client_mutation_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate message client_mutation_id values already exist. Resolve them after backup before creating the unique index.';
  end if;

  if exists (
    select 1
      from public.study_room_board_events
     where client_mutation_id is not null
     group by user_id, client_mutation_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate whiteboard client_mutation_id values already exist. Resolve them after backup before creating the unique index.';
  end if;
end;
$$;

create unique index if not exists study_room_messages_user_client_mutation_uidx
  on public.study_room_messages (user_id, client_mutation_id);
create unique index if not exists study_room_board_events_user_client_mutation_uidx
  on public.study_room_board_events (user_id, client_mutation_id);

-- A definer-owned read avoids querying the RLS-protected event table from its
-- own INSERT policy. The authenticated caller remains bound to their own UID.
create or replace function public.nb_user_owns_whiteboard_undo_target(
  p_target_event_id text,
  p_room_id uuid,
  p_board_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
     and p_user_id = (select auth.uid())
     and p_room_id is not null
     and p_board_id is not null
     and p_target_event_id is not null
     and btrim(p_target_event_id) <> ''
     and exists (
       select 1
         from public.study_room_board_events as target
        where target.id::text = p_target_event_id
          and target.room_id = p_room_id
          and target.board_id = p_board_id
          and target.user_id = (select auth.uid())
          and target.event_type in ('stroke', 'clear')
     );
$$;

revoke all on function public.nb_user_owns_whiteboard_undo_target(text, uuid, uuid, uuid)
  from public, anon;
grant execute on function public.nb_user_owns_whiteboard_undo_target(text, uuid, uuid, uuid)
  to authenticated;

do $$
declare
  v_function oid := to_regprocedure('public.nb_user_owns_whiteboard_undo_target(text,uuid,uuid,uuid)')::oid;
  v_function_owner oid;
  v_table_owner oid;
  v_force_rls boolean;
begin
  select p.proowner
    into v_function_owner
    from pg_proc p
   where p.oid = v_function;
  if v_function is null or v_function_owner is null then
    raise exception 'Could not verify the whiteboard undo validator after creation.';
  end if;

  if not exists (
    select 1
      from pg_proc p
     where p.oid = v_function
       and p.prosecdef
       and pg_get_function_result(p.oid) = 'boolean'
       and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=""%'
  ) then
    raise exception 'The whiteboard undo validator must remain SECURITY DEFINER with a restricted empty search_path and boolean return type.';
  end if;

  select c.relowner, c.relforcerowsecurity
    into v_table_owner, v_force_rls
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'study_room_board_events';

  if not exists (
    select 1
      from pg_roles r
     where r.oid = v_function_owner
       and (
         r.rolbypassrls
         or r.rolsuper
         or (v_function_owner = v_table_owner and not v_force_rls)
       )
  ) then
    raise exception 'The undo validator owner cannot bypass study_room_board_events RLS. Review function/table ownership and FORCE ROW LEVEL SECURITY before continuing.';
  end if;

  if has_function_privilege('anon', v_function, 'EXECUTE')
     or exists (
       select 1
         from pg_proc p,
              lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) as acl
        where p.oid = v_function
          and acl.privilege_type = 'EXECUTE'
             and acl.grantee not in (
               0,
               (select oid from pg_roles where rolname = 'anon'),
               (select oid from pg_roles where rolname = 'authenticated'),
               v_function_owner
             )
     ) then
    raise exception 'The undo validator has an execution grant outside authenticated and its owner.';
  end if;
  if not has_function_privilege('authenticated', v_function, 'EXECUTE') then
    raise exception 'The authenticated role cannot execute the whiteboard undo validator.';
  end if;
end;
$$;

-- Keep a permissive insert policy so PostgreSQL's permissive-policy gate is
-- satisfied. The restrictive validator below ANDs with every permissive rule.
drop policy if exists "NEXTBYTE members append own whiteboard events"
  on public.study_room_board_events;
create policy "NEXTBYTE members append own whiteboard events"
  on public.study_room_board_events
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (public.is_study_room_member(room_id) or public.is_study_room_owner(room_id))
    and exists (
      select 1
        from public.study_room_boards as board
       where board.id = study_room_board_events.board_id
         and board.room_id = study_room_board_events.room_id
    )
  );

-- AND with every permissive INSERT policy, preventing older permissive rules
-- from bypassing ownership, membership, board pairing, or undo/redo checks.
drop policy if exists "NEXTBYTE enforce whiteboard event validation V44"
  on public.study_room_board_events;
create policy "NEXTBYTE enforce whiteboard event validation V44"
  on public.study_room_board_events
  as restrictive
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (public.is_study_room_member(room_id) or public.is_study_room_owner(room_id))
    and exists (
      select 1
        from public.study_room_boards as board
       where board.id = study_room_board_events.board_id
         and board.room_id = study_room_board_events.room_id
    )
    and (
      event_type in ('stroke', 'clear')
      or (
        event_type in ('undo', 'redo')
        and public.nb_user_owns_whiteboard_undo_target(
          event_data ->> 'target_event_id',
          room_id,
          board_id,
          user_id
        )
      )
    )
  );

-- Keep the existing public/private creation contract even if older permissive
-- INSERT policies remain. This is intentionally a restrictive policy; it does
-- not delete or rewrite any of the live policy set.
drop policy if exists "NEXTBYTE enforce room creation boundary V44"
  on public.study_rooms;
create policy "NEXTBYTE enforce room creation boundary V44"
  on public.study_rooms
  as restrictive
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and (
      (
        room_type = 'private'
        and invite_code is null
        and is_discoverable is false
        and max_capacity = 1
      )
      or
      (
        room_type = 'public'
        and is_discoverable is true
        and max_capacity between 2 and 100
      )
    )
  );

comment on column public.study_room_messages.client_mutation_id is
  'Client idempotency key for queued offline room messages and file metadata.';
comment on column public.study_room_board_events.client_mutation_id is
  'Client idempotency key for queued offline whiteboard events.';

commit;

-- Verify after staging:
-- select table_name, column_name, data_type from information_schema.columns
-- where table_schema = 'public'
--   and table_name in ('study_room_messages','study_room_board_events')
--   and column_name = 'client_mutation_id';
-- select tablename, policyname, permissive, roles, cmd, qual, with_check
-- from pg_policies
-- where schemaname = 'public'
--   and tablename in ('study_rooms','study_room_board_events')
-- order by tablename, cmd, policyname;
-- select indexname, indexdef from pg_indexes
-- where schemaname = 'public'
--   and indexname in (
--     'study_room_messages_user_client_mutation_uidx',
--     'study_room_board_events_user_client_mutation_uidx'
--   );

-- PRE-ROLLBACK VERIFICATION (run in the staging transaction context before rollback):
-- select c.relname, c.relrowsecurity
--   from pg_class c join pg_namespace n on n.oid=c.relnamespace
--  where n.nspname='public'
--    and c.relname in ('study_rooms','study_room_members','study_room_messages',
--                      'study_room_boards','study_room_board_events')
--  order by c.relname;
-- select tablename, policyname, permissive, cmd, with_check
--   from pg_policies
--  where schemaname='public'
--    and tablename in ('study_rooms','study_room_board_events')
--  order by tablename, policyname;
-- select p.proname, p.prosecdef, pg_get_userbyid(p.proowner) as owner,
--        pg_get_function_identity_arguments(p.oid) as arguments
--   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
--  where n.nspname='public'
--    and p.proname='nb_user_owns_whiteboard_undo_target';
-- select indexname, indexdef from pg_indexes
--  where schemaname='public'
--    and indexname in (
--      'study_room_messages_user_client_mutation_uidx',
--      'study_room_board_events_user_client_mutation_uidx'
--    );

-- ROLLBACK (run only in staging review; run inside begin/rollback or begin/commit
-- after taking a verified backup). This does not delete application rows or Storage
-- objects and restores the exact permissive V41 INSERT policy and its undo/redo
-- target validation. Compare the pre-rollback inventory with the saved pre-V44
-- inventory. Drop the validator/indexes below only if V44 created them; restore
-- saved definitions instead if same-named objects existed before V44.
-- begin;
-- drop policy if exists "NEXTBYTE enforce whiteboard event validation V44" on public.study_room_board_events;
-- drop policy if exists "NEXTBYTE members append own whiteboard events" on public.study_room_board_events;
--
-- -- Restore the exact V41 INSERT policy from
-- -- NEXTBYTE_V41_PROFILE_AND_WHITEBOARD_EVENTS_MIGRATION.sql.
-- create policy "NEXTBYTE members append own whiteboard events"
-- on public.study_room_board_events
-- for insert to authenticated
-- with check (
--   user_id = (select auth.uid())
--   and (public.is_study_room_member(room_id) or public.is_study_room_owner(room_id))
--   and exists (
--     select 1
--       from public.study_room_boards as board
--      where board.id = study_room_board_events.board_id
--        and board.room_id = study_room_board_events.room_id
--   )
--   and (
--     event_type in ('stroke', 'clear')
--     or (
--       event_type in ('undo', 'redo')
--       and nullif(event_data ->> 'target_event_id', '') is not null
--       and exists (
--         select 1
--           from public.study_room_board_events as target
--          where target.id::text = (study_room_board_events.event_data ->> 'target_event_id')
--            and target.room_id = study_room_board_events.room_id
--            and target.board_id = study_room_board_events.board_id
--            and target.user_id = (select auth.uid())
--            and target.event_type in ('stroke', 'clear')
--       )
--     )
--   )
-- );
--
-- drop policy if exists "NEXTBYTE enforce room creation boundary V44" on public.study_rooms;
-- -- Only drop this function when it was absent in the saved pre-V44 inventory.
-- drop function if exists public.nb_user_owns_whiteboard_undo_target(text, uuid, uuid, uuid);
-- -- Only drop these indexes when they were absent in the saved pre-V44 inventory.
-- drop index if exists public.study_room_messages_user_client_mutation_uidx;
-- drop index if exists public.study_room_board_events_user_client_mutation_uidx;
-- -- Keep client_mutation_id columns for compatibility with the offline queue.
-- commit;

-- POST-ROLLBACK VERIFICATION:
-- select tablename, policyname, permissive, cmd, with_check
--   from pg_policies
--  where schemaname='public'
--    and tablename in ('study_rooms','study_room_board_events')
--  order by tablename, policyname;
-- select c.relname, c.relrowsecurity
--   from pg_class c join pg_namespace n on n.oid=c.relnamespace
--  where n.nspname='public'
--    and c.relname='study_room_board_events';
-- select to_regprocedure('public.nb_user_owns_whiteboard_undo_target(text,uuid,uuid,uuid)')
--        as v44_validator_after_rollback;
