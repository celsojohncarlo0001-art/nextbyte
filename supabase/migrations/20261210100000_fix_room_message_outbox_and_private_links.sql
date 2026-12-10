-- Add idempotency support for the room offline outbox and allow room links
-- in owner-only private rooms without weakening room membership checks.

ALTER TABLE public.study_room_messages
  ADD COLUMN IF NOT EXISTS client_mutation_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS study_room_messages_user_client_mutation_uidx
  ON public.study_room_messages (user_id, client_mutation_id);

CREATE OR REPLACE FUNCTION public.is_private_room_activity_payload(p_body text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $function$
DECLARE
  v_payload jsonb;
  v_kind text;
BEGIN
  IF p_body IS NULL OR pg_catalog.left(p_body, 13) <> 'NB_SHARED_V1:' THEN
    RETURN false;
  END IF;

  BEGIN
    v_payload := pg_catalog.substr(p_body, 14)::jsonb;
  EXCEPTION WHEN others THEN
    RETURN false;
  END;

  v_kind := coalesce(v_payload ->> 'kind', '');
  RETURN v_kind = ANY (ARRAY[
    'shared-note',
    'shared-task',
    'shared-task-response',
    'shared-file',
    'shared-board',
    'shared-quiz',
    'shared-quiz-answer',
    'shared-poll-vote',
    'shared-focus-session',
    'link',
    'file'
  ]::text[]);
END;
$function$;
