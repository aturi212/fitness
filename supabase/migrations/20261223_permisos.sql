-- Permisos del usuario (consentimientos). Es un registro: cada cambio es una
-- fila nueva y manda la última de cada tipo. Nadie la edita ni la borra desde
-- la app; se va con la cuenta. Aplicar ANTES de publicar la app que la usa.
--   salud    = tratar datos de salud (necesario)
--   terminos = mayoría de edad y términos de uso (necesario)
--   ia       = enviar datos a Anthropic para el Coach y las comidas
--   mejora   = que el responsable revise registros y conversaciones
create table if not exists public.consents (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('salud', 'terminos', 'ia', 'mejora')),
  version    text not null check (length(version) <= 20),
  granted    boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists consents_user_kind on public.consents (user_id, kind, id desc);

alter table public.consents enable row level security;

-- La fecha y el usuario los pone el servidor: no se pueden enviar.
revoke all on public.consents from public, anon, authenticated;
grant select on public.consents to authenticated;
grant insert (kind, version, granted) on public.consents to authenticated;

drop policy if exists "consents: cada uno lee lo suyo" on public.consents;
create policy "consents: cada uno lee lo suyo" on public.consents
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "consents: cada uno apunta lo suyo" on public.consents;
create policy "consents: cada uno apunta lo suyo" on public.consents
  for insert to authenticated with check (user_id = (select auth.uid()));

-- Funciones internas de las invitaciones: las llaman los triggers, nunca la
-- app. invite_valid se queda abierta: el alta la usa antes de haber sesión.
revoke execute on function public.consume_invite(uuid, text) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_user_confirmed() from public, anon, authenticated;
revoke execute on function public.handle_profile_onboarded() from public, anon, authenticated;
alter function public.set_updated_at() set search_path = '';
