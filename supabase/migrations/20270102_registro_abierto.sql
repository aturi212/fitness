-- Registro sin invitación. Esta migración NO abre nada: registro_abierto()
-- empieza en false y todo sigue igual. Para abrirlo a todo el mundo:
--   create or replace function public.registro_abierto() returns boolean
--   language sql stable set search_path to '' as 'select true';
-- La app pregunta al entrar en «Crear cuenta»: no hace falta otra versión.
create or replace function public.registro_abierto()
returns boolean language sql stable set search_path to '' as 'select false';
revoke all on function public.registro_abierto() from public;
grant execute on function public.registro_abierto() to anon, authenticated, service_role;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_code text := nullif(trim(coalesce(new.raw_user_meta_data->>'invite_code', '')), '');
begin
  if not public.registro_abierto() and not exists (
    select 1 from public.invites
     where lower(code) = lower(coalesce(v_code, ''))
       and uses < max_uses
       and (expires_at is null or expires_at > now())
  ) then
    raise exception 'INVITE_INVALID' using errcode = 'check_violation';
  end if;

  insert into public.routines (user_id, id, name, tag, muscle_groups, optional, updated_at)
  values (new.id, 'rest', 'Descanso', 'REST', '{}', false, now())
  on conflict do nothing;

  insert into public.plan (user_id, id, name, status, weekly_schedule, updated_at)
  values (new.id, 1, 'Mi plan', 'active', '{}'::jsonb, now())
  on conflict do nothing;

  insert into public.profiles (user_id, display_name)
  values (new.id, nullif(trim(coalesce(new.raw_user_meta_data->>'display_name', '')), ''))
  on conflict do nothing;

  if new.email_confirmed_at is not null then
    perform public.consume_invite(new.id, v_code);
  end if;

  return new;
end;
$function$;
