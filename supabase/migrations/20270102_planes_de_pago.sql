-- Planes de pago: light, normal, unlimited (precios decididos el 2-ene-2027).
-- plan_desde / plan_hasta: el mes en curso de la suscripción, de renovación a
-- renovación. NULL = Gratis. Aplicar junto con el despliegue de `chat` y
-- `nutrition`. Los nombres antiguos (basic, premium) no los tenía nadie.
alter table public.profiles drop constraint if exists profiles_plan_check;
alter table public.profiles add constraint profiles_plan_check
  check (plan is null or plan in ('free', 'light', 'normal', 'unlimited'));
alter table public.profiles add column if not exists plan_desde timestamptz;
alter table public.profiles add column if not exists plan_hasta timestamptz;
-- Última compra aplicada y cuándo la firmó Apple (función `suscripcion`)
alter table public.profiles add column if not exists plan_recibo text;
alter table public.profiles add column if not exists plan_firmado timestamptz;
comment on column public.profiles.plan is 'free | light | normal | unlimited. NULL = free. Lo escribe solo el servidor.';

-- El usuario no puede cambiarse ni el plan ni sus fechas
create or replace function public.profiles_plan_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(auth.role(), 'service_role') = 'service_role' then return new; end if;
  if tg_op = 'INSERT' then
    if new.plan is not null or new.plan_desde is not null or new.plan_hasta is not null
       or new.plan_recibo is not null or new.plan_firmado is not null then
      raise exception 'plan solo lo cambia el servidor';
    end if;
  elsif (new.plan, new.plan_desde, new.plan_hasta, new.plan_recibo, new.plan_firmado)
     is distinct from (old.plan, old.plan_desde, old.plan_hasta, old.plan_recibo, old.plan_firmado) then
    raise exception 'plan solo lo cambia el servidor';
  end if;
  return new;
end;
$$;
