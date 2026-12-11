-- ════════════════════════════════════════════════════════════════════
-- Topografía VIDUSA — esquema completo de Supabase
-- Reconstruido a partir de index.html (el proyecto original se perdió).
-- Correr UNA vez en: Supabase → SQL Editor → New query → Run.
-- ════════════════════════════════════════════════════════════════════

-- ── 1. PERFILES (1 fila por usuario de Auth) ────────────────────────
create table if not exists public.perfiles (
  id       uuid primary key references auth.users(id) on delete cascade,
  nombre   text not null,
  correo   text not null,
  rol      text not null default 'obra' check (rol in ('admin','topografo','obra')),
  creado   timestamptz not null default now()
);

-- Rol del usuario actual (security definer para no chocar con RLS)
create or replace function public.mi_rol()
returns text language sql stable security definer set search_path = public as $$
  select rol from public.perfiles where id = auth.uid();
$$;

-- Al registrarse (signUp) se crea su perfil. Solo se aceptan obra/topografo
-- desde el registro; 'admin' solo se asigna por SQL.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_rol text := new.raw_user_meta_data->>'rol';
begin
  if v_rol is null or v_rol not in ('obra','topografo') then
    v_rol := 'obra';
  end if;
  insert into public.perfiles (id, nombre, correo, rol)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'nombre'), ''), split_part(new.email, '@', 1)),
    new.email,
    v_rol
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── 2. INCIDENCIAS ──────────────────────────────────────────────────
create sequence if not exists public.incidencias_folio_seq;

create table if not exists public.incidencias (
  id                 bigint generated always as identity primary key,
  folio              text not null unique
                     default ('TOPO-' || lpad(nextval('public.incidencias_folio_seq')::text, 4, '0')),
  fraccionamiento    text,
  tipo_proyecto      text,
  manzana            text,
  calle              text,
  cajon              text,          -- texto: el form manda '' cuando va vacío
  desc_solicitud     text,
  desc_actividad     text,
  comentarios        text,
  motivo_cancelacion text,
  solicitante_id     uuid references public.perfiles(id) on delete set null,
  topografo_id       uuid references public.perfiles(id) on delete set null,
  estatus            text not null default 'Pendiente'
                     check (estatus in ('Pendiente','En proceso','Resuelta','Cancelada')),
  solucion           text,
  calificacion       text,
  fecha_actividad    date,
  fecha_requerida    date,
  programado         text,
  semana             text,
  vivienda_trazada   text,
  fecha_creacion     timestamptz not null default now(),
  fecha_limite       timestamptz,
  fecha_contestado   timestamptz
);
-- Los nombres de FK por defecto quedan como los usa la app:
--   incidencias_solicitante_id_fkey / incidencias_topografo_id_fkey

create index if not exists incidencias_solicitante_idx on public.incidencias(solicitante_id);
create index if not exists incidencias_topografo_idx   on public.incidencias(topografo_id);

-- ── 3. MOVIMIENTOS (historial de cambios, solo lo ve Admin) ─────────
create table if not exists public.movimientos (
  id              bigint generated always as identity primary key,
  fecha           timestamptz not null default now(),
  incidencia_id   bigint references public.incidencias(id) on delete set null,
  folio           text,
  usuario_id      uuid references public.perfiles(id) on delete set null,
  campo           text not null,
  valor_anterior  text,
  valor_nuevo     text
);
-- FK por defecto: movimientos_usuario_id_fkey (la usa la app)

create or replace function public.log_movimiento_incidencia()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  k      text;
  v_old  text;
  v_new  text;
  campos text[] := array[
    'fraccionamiento','tipo_proyecto','manzana','cajon','calle','desc_solicitud',
    'desc_actividad','comentarios','motivo_cancelacion','estatus','topografo_id',
    'solucion','calificacion','fecha_actividad','fecha_requerida','programado',
    'semana','vivienda_trazada'
  ];
begin
  foreach k in array campos loop
    v_old := nullif(to_jsonb(old)->>k, '');
    v_new := nullif(to_jsonb(new)->>k, '');
    if v_old is distinct from v_new then
      if k = 'topografo_id' then
        v_old := coalesce((select nombre from public.perfiles where id = old.topografo_id), v_old);
        v_new := coalesce((select nombre from public.perfiles where id = new.topografo_id), v_new);
      end if;
      insert into public.movimientos (incidencia_id, folio, usuario_id, campo, valor_anterior, valor_nuevo)
      values (new.id, new.folio, auth.uid(), k, v_old, v_new);
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists trg_log_movimiento_incidencia on public.incidencias;
create trigger trg_log_movimiento_incidencia
  after update on public.incidencias
  for each row execute function public.log_movimiento_incidencia();

-- ── 4. PERMISOS (RLS) ───────────────────────────────────────────────
alter table public.perfiles    enable row level security;
alter table public.incidencias enable row level security;
alter table public.movimientos enable row level security;

revoke all on public.perfiles, public.incidencias, public.movimientos from anon;
grant select, update                 on public.perfiles    to authenticated;
grant select, insert, update, delete on public.incidencias to authenticated;
grant select                         on public.movimientos to authenticated;
grant usage on sequence public.incidencias_folio_seq to authenticated;

-- PERFILES: cualquiera con sesión ve nombres (lista de topógrafos, joins);
-- solo Admin modifica (p. ej. cambiar rol).
drop policy if exists perfiles_select on public.perfiles;
create policy perfiles_select on public.perfiles
  for select to authenticated using (true);

drop policy if exists perfiles_update_admin on public.perfiles;
create policy perfiles_update_admin on public.perfiles
  for update to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');

-- INCIDENCIAS
drop policy if exists inc_select on public.incidencias;
create policy inc_select on public.incidencias
  for select to authenticated using (true);

drop policy if exists inc_insert on public.incidencias;
create policy inc_insert on public.incidencias
  for insert to authenticated
  with check (public.mi_rol() in ('obra','admin') and solicitante_id = auth.uid());

drop policy if exists inc_update_admin on public.incidencias;
create policy inc_update_admin on public.incidencias
  for update to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');

drop policy if exists inc_update_obra on public.incidencias;
create policy inc_update_obra on public.incidencias
  for update to authenticated
  using (public.mi_rol() = 'obra' and solicitante_id = auth.uid())
  with check (public.mi_rol() = 'obra' and solicitante_id = auth.uid());

drop policy if exists inc_update_topografo on public.incidencias;
create policy inc_update_topografo on public.incidencias
  for update to authenticated
  using (public.mi_rol() = 'topografo') with check (public.mi_rol() = 'topografo');

drop policy if exists inc_delete_admin on public.incidencias;
create policy inc_delete_admin on public.incidencias
  for delete to authenticated using (public.mi_rol() = 'admin');

-- MOVIMIENTOS: solo Admin los lee; los escribe el trigger.
drop policy if exists mov_select_admin on public.movimientos;
create policy mov_select_admin on public.movimientos
  for select to authenticated using (public.mi_rol() = 'admin');

-- ── 5. PRIMER ADMIN ─────────────────────────────────────────────────
-- Después de registrarte en la app (o crear el usuario en
-- Authentication → Add user), corre esto con tu correo:
--
-- update public.perfiles set rol = 'admin' where correo = 'tu_correo@vidusa.com';
