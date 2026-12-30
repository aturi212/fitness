-- «Cómo se hace»: lo que el Coach ya contestó de cada ejercicio, para no volver
-- a pagarlo. Solo la toca la función `chat` (service role): sin políticas.
-- Aplicar ANTES de desplegar `chat`.
create table if not exists public.exercise_answers (
  exercise_id text primary key references public.exercises(id) on delete cascade,
  nombre      text not null,
  texto       text not null,
  video_url   text,
  video_titulo text,
  revisado    timestamptz not null default now()
);
alter table public.exercise_answers enable row level security;
revoke all on public.exercise_answers from anon, authenticated;

-- 'exercise': una fila por llamada. No gasta mensajes del Coach; tiene su tope.
alter table public.ai_usage drop constraint if exists ai_usage_kind_check;
alter table public.ai_usage add constraint ai_usage_kind_check
  check (kind = any (array['coach','coach_round','photo','text','nutritionist','coach_search','draft','meal','exercise']));

create or replace function public.ai_usage_counts(p_user uuid)
returns json
language sql
stable security definer
set search_path to 'public'
as $function$
  with d as (
    select (date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid') as dia
  )
  select json_build_object(
    'minute',       count(*) filter (where u.user_id = p_user and u.kind not in ('coach_round', 'coach_search', 'meal')
                                       and u.created_at > now() - interval '1 minute'),
    'coach',        count(*) filter (where u.user_id = p_user and u.kind = 'coach' and u.created_at >= d.dia),
    'photo',        count(*) filter (where u.user_id = p_user and u.kind = 'photo' and u.created_at >= d.dia),
    'nutritionist', count(*) filter (where u.user_id = p_user and u.kind = 'nutritionist' and u.created_at >= d.dia),
    'draft',        count(*) filter (where u.user_id = p_user and u.kind = 'draft' and u.created_at >= d.dia),
    'exercise',     count(*) filter (where u.user_id = p_user and u.kind = 'exercise' and u.created_at >= d.dia),
    'global',       count(*) filter (where u.kind not in ('coach_search', 'meal') and u.created_at >= d.dia)
  )
  from d left join public.ai_usage u on u.created_at >= least(d.dia, now() - interval '1 minute')
  group by d.dia;
$function$;
