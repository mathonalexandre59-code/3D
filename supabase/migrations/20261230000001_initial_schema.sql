-- ARCHI CHAT AI — schéma initial
--
-- Hiérarchie :  organisation → projet → scénario → versions du programme
--
-- Règle de sécurité : chaque ligne appartient à une organisation, et PostgreSQL
-- lui-même (Row Level Security, « RLS ») refuse l'accès aux autres organisations.
-- Même en cas d'erreur dans le code de l'application, un client ne peut donc pas
-- lire les projets d'un autre.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ───────────────────────────── Tables ─────────────────────────────

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  -- Renseigné une fois le projet de démonstration créé, pour ne pas le recréer
  -- si l'utilisateur le supprime.
  demo_seeded_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.memberships (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- owner : tous les droits · editor : crée et modifie · viewer : consulte
  role text not null check (role in ('owner', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);
create index memberships_user_id_idx on public.memberships (user_id);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  city text not null check (char_length(city) between 1 and 120),
  brief text not null default '' check (char_length(brief) <= 4000),
  is_demo boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_organization_id_idx on public.projects (organization_id, updated_at desc);

create table public.scenarios (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  is_main boolean not null default false,
  current_revision_id uuid,
  created_at timestamptz not null default now()
);
create index scenarios_project_id_idx on public.scenarios (project_id);
-- Un seul scénario principal par projet.
create unique index scenarios_one_main_per_project on public.scenarios (project_id) where is_main;

-- Historique : une modification AJOUTE une version, elle n'en écrase jamais une.
-- Annuler revient à faire pointer le scénario vers une version précédente.
create table public.program_revisions (
  id uuid primary key default gen_random_uuid(),
  scenario_id uuid not null references public.scenarios (id) on delete cascade,
  number integer not null check (number >= 1),
  summary text not null check (char_length(summary) between 1 and 500),
  program jsonb not null check (
    jsonb_typeof(program) = 'object'
    and program ? 'schemaVersion'
    and jsonb_typeof(program -> 'units') = 'array'
    and pg_column_size(program) < 1000000
  ),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (scenario_id, number),
  unique (scenario_id, id)
);

-- La version courante doit appartenir au même scénario.
alter table public.scenarios
  add constraint scenarios_current_revision_fkey
  foreign key (id, current_revision_id)
  references public.program_revisions (scenario_id, id);

-- « Derniers projets ouverts » est propre à chaque utilisateur.
create table public.project_opens (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  opened_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_opens_user_id_idx on public.project_opens (user_id);

-- ─────────────────── Fonctions d'autorisation ───────────────────
-- SECURITY DEFINER : elles lisent `memberships` sans repasser par ses propres
-- règles, ce qui éviterait une boucle infinie. Elles sont dans un schéma privé,
-- inaccessible depuis l'API.

create function private.has_role(p_organization_id uuid, p_roles text[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = p_organization_id
      and m.user_id = (select auth.uid())
      and m.role = any (p_roles)
  );
$$;

create function private.has_project_role(p_project_id uuid, p_roles text[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_project_id and private.has_role(p.organization_id, p_roles)
  );
$$;

create function private.has_scenario_role(p_scenario_id uuid, p_roles text[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.scenarios s
    where s.id = p_scenario_id and private.has_project_role(s.project_id, p_roles)
  );
$$;

revoke all on all functions in schema private from public;
grant execute on all functions in schema private to authenticated;

-- ─────────────────── Règles d'accès (RLS) ───────────────────

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.projects enable row level security;
alter table public.scenarios enable row level security;
alter table public.program_revisions enable row level security;
alter table public.project_opens enable row level security;

create policy "membres : lire leur organisation" on public.organizations
  for select to authenticated
  using (private.has_role(id, array['owner', 'editor', 'viewer']));
create policy "propriétaires : modifier l'organisation" on public.organizations
  for update to authenticated
  using (private.has_role(id, array['owner']))
  with check (private.has_role(id, array['owner']));

-- Aucune règle d'écriture : personne ne peut s'ajouter à une organisation ou
-- augmenter ses droits depuis l'API.
create policy "membres : voir les membres de leur organisation" on public.memberships
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'editor', 'viewer']));

create policy "membres : lire les projets" on public.projects
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'editor', 'viewer']));
create policy "éditeurs : créer un projet" on public.projects
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'editor'])
              and created_by = (select auth.uid()));
create policy "éditeurs : modifier un projet" on public.projects
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'editor']))
  with check (private.has_role(organization_id, array['owner', 'editor']));
create policy "propriétaires : supprimer un projet" on public.projects
  for delete to authenticated
  using (private.has_role(organization_id, array['owner']));

create policy "membres : lire les scénarios" on public.scenarios
  for select to authenticated
  using (private.has_project_role(project_id, array['owner', 'editor', 'viewer']));
create policy "éditeurs : créer un scénario" on public.scenarios
  for insert to authenticated
  with check (private.has_project_role(project_id, array['owner', 'editor']));
create policy "éditeurs : modifier un scénario" on public.scenarios
  for update to authenticated
  using (private.has_project_role(project_id, array['owner', 'editor']))
  with check (private.has_project_role(project_id, array['owner', 'editor']));
create policy "éditeurs : supprimer une variante" on public.scenarios
  for delete to authenticated
  using (not is_main and private.has_project_role(project_id, array['owner', 'editor']));

-- Ni modification ni suppression : l'historique est inaltérable.
create policy "membres : lire l'historique" on public.program_revisions
  for select to authenticated
  using (private.has_scenario_role(scenario_id, array['owner', 'editor', 'viewer']));
create policy "éditeurs : ajouter une version" on public.program_revisions
  for insert to authenticated
  with check (private.has_scenario_role(scenario_id, array['owner', 'editor'])
              and created_by = (select auth.uid()));

create policy "utilisateur : ses ouvertures de projet" on public.project_opens
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
              and private.has_project_role(project_id, array['owner', 'editor', 'viewer']));

-- Droits de base explicites. Les visiteurs non connectés (`anon`) n'ont accès à rien.
revoke all on all tables in schema public from anon, authenticated;
grant select on public.organizations, public.memberships to authenticated;
grant update (name, demo_seeded_at) on public.organizations to authenticated;
grant select, insert, delete on public.projects to authenticated;
grant update (name, city, brief) on public.projects to authenticated;
grant select, insert, delete on public.scenarios to authenticated;
grant update (name, is_main, current_revision_id) on public.scenarios to authenticated;
grant select, insert on public.program_revisions to authenticated;
grant select, insert, update, delete on public.project_opens to authenticated;

-- ─────────────────── Automatismes ───────────────────

-- À l'inscription : création de l'organisation de l'utilisateur, dont il est propriétaire.
create function private.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := left(btrim(coalesce(new.raw_user_meta_data ->> 'organization_name', '')), 120);
  v_organization_id uuid;
begin
  insert into public.organizations (name)
  values (coalesce(nullif(v_name, ''), 'Mon organisation'))
  returning id into v_organization_id;
  insert into public.memberships (organization_id, user_id, role)
  values (v_organization_id, new.id, 'owner');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.touch_project()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger projects_touch
  before update on public.projects
  for each row execute function private.touch_project();

-- Une nouvelle version d'un programme compte comme une modification du projet.
create function private.touch_project_from_scenario()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.projects set updated_at = now() where id = new.project_id;
  return null;
end;
$$;

create trigger scenarios_touch_project
  after update of current_revision_id, is_main, name on public.scenarios
  for each row execute function private.touch_project_from_scenario();

revoke all on all functions in schema private from public;

-- ─────────────────── Opérations appelées par l'application ───────────────────
-- SECURITY INVOKER : exécutées avec les droits de l'utilisateur, donc soumises
-- aux règles ci-dessus. Une fonction = une transaction : tout est créé, ou rien.

create function public.create_project(
  p_name text,
  p_city text,
  p_brief text,
  p_program jsonb,
  p_is_demo boolean default false,
  p_organization_id uuid default null
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_organization_id uuid := p_organization_id;
  v_project_id uuid;
  v_scenario_id uuid;
  v_revision_id uuid;
begin
  if v_organization_id is null then
    select m.organization_id into v_organization_id
    from public.memberships m
    where m.user_id = (select auth.uid()) and m.role in ('owner', 'editor')
    order by m.created_at, m.organization_id
    limit 1;
  end if;
  if v_organization_id is null then
    raise exception 'Aucune organisation dans laquelle créer un projet.' using errcode = '42501';
  end if;

  insert into public.projects (organization_id, name, city, brief, is_demo)
  values (v_organization_id, p_name, p_city, p_brief, p_is_demo)
  returning id into v_project_id;

  insert into public.scenarios (project_id, name, is_main)
  values (v_project_id, 'Programme initial', true)
  returning id into v_scenario_id;

  insert into public.program_revisions (scenario_id, number, summary, program)
  values (v_scenario_id, 1, 'Création du projet', p_program)
  returning id into v_revision_id;

  update public.scenarios set current_revision_id = v_revision_id where id = v_scenario_id;
  return v_project_id;
end;
$$;

-- Crée le projet de démonstration une seule fois par organisation.
-- Renvoie null s'il a déjà été créé.
create function public.seed_demo_project(
  p_name text,
  p_city text,
  p_brief text,
  p_program jsonb
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_organization_id uuid;
begin
  update public.organizations o
  set demo_seeded_at = now()
  where o.demo_seeded_at is null
    and o.id = (
      select m.organization_id from public.memberships m
      where m.user_id = (select auth.uid()) and m.role = 'owner'
      order by m.created_at, m.organization_id
      limit 1
    )
  returning o.id into v_organization_id;
  if v_organization_id is null then
    return null;
  end if;
  return public.create_project(p_name, p_city, p_brief, p_program, true, v_organization_id);
end;
$$;

revoke all on function public.create_project(text, text, text, jsonb, boolean, uuid) from public, anon;
revoke all on function public.seed_demo_project(text, text, text, jsonb) from public, anon;
grant execute on function public.create_project(text, text, text, jsonb, boolean, uuid) to authenticated;
grant execute on function public.seed_demo_project(text, text, text, jsonb) to authenticated;
