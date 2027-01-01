-- ARCHI CHAT AI : installation complète, pour une base Supabase VIDE.
-- À coller en entier dans « SQL Editor », puis « Run ». Une erreur annule tout : rien n'est fait à moitié.
-- Ce fichier est produit par « npm run db:installation ». Ne le modifiez pas à la main.

do $$
begin
  if to_regclass('public.projects') is not null then
    raise exception 'La base est déjà installée. Rien n''a été modifié.';
  end if;
end;
$$;

-- ════════ 20261230000001_initial_schema.sql ════════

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

-- ════════ 20261230100000_assistant.sql ════════

-- ARCHI CHAT AI — assistant (phase 2)
--
--  1. enregistrer une nouvelle version du programme, après validation ;
--  2. compter les appels à l'IA, pour suivre et plafonner les dépenses.

-- ───────────────── 1. Nouvelle version du programme ─────────────────

-- Les mots de l'utilisateur, si la version vient d'une demande à l'assistant.
alter table public.program_revisions
  add column prompt text check (char_length(prompt) between 1 and 1000);

-- Ajoute une version et la rend courante, en une seule transaction.
-- Si le programme a changé depuis `p_base_revision_id`, rien n'est enregistré :
-- on n'écrase jamais sans avertissement le travail d'un collègue.
create function public.add_program_revision(
  p_scenario_id uuid,
  p_base_revision_id uuid,
  p_summary text,
  p_prompt text,
  p_program jsonb
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_current_id uuid;
  v_revision public.program_revisions;
begin
  -- `for update` : deux validations simultanées passent l'une après l'autre.
  -- Avec les règles RLS, un simple lecteur ne trouve ici aucune ligne.
  select s.current_revision_id into v_current_id
  from public.scenarios s
  where s.id = p_scenario_id
  for update;
  if not found then
    raise exception 'Scénario introuvable ou droits insuffisants.' using errcode = '42501';
  end if;
  if v_current_id is distinct from p_base_revision_id then
    raise exception 'Le programme a été modifié entre-temps.' using errcode = 'PT409';
  end if;

  insert into public.program_revisions (scenario_id, number, summary, prompt, program)
  select p_scenario_id, max(r.number) + 1, p_summary, p_prompt, p_program
  from public.program_revisions r
  where r.scenario_id = p_scenario_id
  returning * into v_revision;

  update public.scenarios set current_revision_id = v_revision.id where id = p_scenario_id;
  return jsonb_build_object(
    'id', v_revision.id,
    'number', v_revision.number,
    'summary', v_revision.summary,
    'prompt', v_revision.prompt,
    'created_at', v_revision.created_at,
    'program', v_revision.program
  );
end;
$$;

-- ───────────────── 2. Consommation de l'IA ─────────────────

create table public.ai_usage (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  model text not null check (char_length(model) between 1 and 80),
  input_tokens integer not null check (input_tokens >= 0),
  cached_input_tokens integer not null check (cached_input_tokens between 0 and input_tokens),
  output_tokens integer not null check (output_tokens >= 0),
  -- Jamais négatif : personne ne peut faire baisser un total déjà atteint.
  cost_usd numeric(12, 8) not null check (cost_usd >= 0),
  created_at timestamptz not null default now()
);
create index ai_usage_organization_id_idx on public.ai_usage (organization_id, created_at);

alter table public.ai_usage enable row level security;

create policy "membres : lire la consommation de leur organisation" on public.ai_usage
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'editor', 'viewer']));
create policy "éditeurs : déclarer un appel" on public.ai_usage
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.has_role(organization_id, array['owner', 'editor'])
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.organization_id = ai_usage.organization_id
    )
  );

-- Ni modification ni suppression, et la date est toujours celle de la base.
revoke all on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;
grant insert (organization_id, project_id, model, input_tokens, cached_input_tokens, output_tokens, cost_usd)
  on public.ai_usage to authenticated;

create function public.record_ai_usage(
  p_project_id uuid,
  p_model text,
  p_input_tokens integer,
  p_cached_input_tokens integer,
  p_output_tokens integer,
  p_cost_usd numeric
) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.ai_usage
    (organization_id, project_id, model, input_tokens, cached_input_tokens, output_tokens, cost_usd)
  select p.organization_id, p.id, p_model, p_input_tokens, p_cached_input_tokens, p_output_tokens, p_cost_usd
  from public.projects p
  where p.id = p_project_id;
  if not found then
    raise exception 'Projet introuvable ou droits insuffisants.' using errcode = '42501';
  end if;
end;
$$;

-- Consommation du mois (UTC) de l'organisation du projet, ou de toutes celles de
-- l'utilisateur si aucun projet n'est donné. Soumise aux règles RLS ci-dessus.
create function public.ai_usage_status(p_project_id uuid default null)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'month_calls', count(*) filter (where u.created_at >= date_trunc('month', now(), 'UTC')),
    'month_cost_usd',
      coalesce(sum(u.cost_usd) filter (where u.created_at >= date_trunc('month', now(), 'UTC')), 0),
    'recent_calls',
      count(*) filter (where u.created_at > now() - interval '1 minute' and u.user_id = (select auth.uid())),
    'allowed', p_project_id is not null and private.has_project_role(p_project_id, array['owner', 'editor'])
  )
  from public.ai_usage u
  where u.created_at >= least(date_trunc('month', now(), 'UTC'), now() - interval '1 minute')
    and (
      p_project_id is null
      or u.organization_id = (select p.organization_id from public.projects p where p.id = p_project_id)
    );
$$;

revoke all on function public.add_program_revision(uuid, uuid, text, text, jsonb) from public, anon;
revoke all on function public.record_ai_usage(uuid, text, integer, integer, integer, numeric) from public, anon;
revoke all on function public.ai_usage_status(uuid) from public, anon;
grant execute on function public.add_program_revision(uuid, uuid, text, text, jsonb) to authenticated;
grant execute on function public.record_ai_usage(uuid, text, integer, integer, integer, numeric) to authenticated;
grant execute on function public.ai_usage_status(uuid) to authenticated;

-- ════════ 20261230120000_history_and_conversation.sql ════════

-- ARCHI CHAT AI — historique, annulation et conversation (phase 3)

-- ───────────────── 1. Annuler et rétablir ─────────────────

-- Version à partir de laquelle celle-ci a été faite. « Annuler » y ramène.
alter table public.program_revisions add column parent_id uuid;
update public.program_revisions r
set parent_id = previous.id
from public.program_revisions previous
where previous.scenario_id = r.scenario_id and previous.number = r.number - 1;
-- La version d'origine appartient forcément au même scénario.
alter table public.program_revisions
  add constraint program_revisions_parent_fkey
  foreign key (scenario_id, parent_id)
  references public.program_revisions (scenario_id, id);

-- Même fonction qu'auparavant, qui retient en plus la version d'origine.
create or replace function public.add_program_revision(
  p_scenario_id uuid,
  p_base_revision_id uuid,
  p_summary text,
  p_prompt text,
  p_program jsonb
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_current_id uuid;
  v_revision public.program_revisions;
begin
  -- `for update` : deux validations simultanées passent l'une après l'autre.
  -- Avec les règles RLS, un simple lecteur ne trouve ici aucune ligne.
  select s.current_revision_id into v_current_id
  from public.scenarios s
  where s.id = p_scenario_id
  for update;
  if not found then
    raise exception 'Scénario introuvable ou droits insuffisants.' using errcode = '42501';
  end if;
  if v_current_id is distinct from p_base_revision_id then
    raise exception 'Le programme a été modifié entre-temps.' using errcode = 'PT409';
  end if;

  insert into public.program_revisions (scenario_id, parent_id, number, summary, prompt, program)
  select p_scenario_id, p_base_revision_id, max(r.number) + 1, p_summary, p_prompt, p_program
  from public.program_revisions r
  where r.scenario_id = p_scenario_id
  returning * into v_revision;

  update public.scenarios set current_revision_id = v_revision.id where id = p_scenario_id;
  return to_jsonb(v_revision);
end;
$$;

-- Annule (vers la version d'origine) ou rétablit (vers une version qui en est issue).
-- Ne crée et n'efface rien : seule la version courante du scénario change.
create function public.move_to_revision(
  p_scenario_id uuid,
  p_base_revision_id uuid,
  p_target_revision_id uuid
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_current_id uuid;
  v_target public.program_revisions;
begin
  select s.current_revision_id into v_current_id
  from public.scenarios s
  where s.id = p_scenario_id
  for update;
  if not found then
    raise exception 'Scénario introuvable ou droits insuffisants.' using errcode = '42501';
  end if;
  if v_current_id is distinct from p_base_revision_id then
    raise exception 'Le programme a été modifié entre-temps.' using errcode = 'PT409';
  end if;

  select t.* into v_target
  from public.program_revisions t
  join public.program_revisions c on c.id = v_current_id
  where t.id = p_target_revision_id
    and t.scenario_id = p_scenario_id
    and (t.id = c.parent_id or t.parent_id = c.id);
  if not found then
    raise exception 'Cette version ne précède ni ne suit la version courante.' using errcode = 'PT409';
  end if;

  update public.scenarios set current_revision_id = v_target.id where id = p_scenario_id;
  return to_jsonb(v_target);
end;
$$;

revoke all on function public.move_to_revision(uuid, uuid, uuid) from public, anon;
grant execute on function public.move_to_revision(uuid, uuid, uuid) to authenticated;

-- ───────────────── 2. Conversation avec l'assistant ─────────────────

-- Propre à chaque utilisateur : ses collègues voient l'historique du programme,
-- pas ses échanges. Seuls les derniers messages sont conservés.
create table public.conversations (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entries jsonb not null check (
    jsonb_typeof(entries) = 'array'
    and jsonb_array_length(entries) <= 60
    and octet_length(entries::text) < 300000
  ),
  updated_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index conversations_user_id_idx on public.conversations (user_id);

alter table public.conversations enable row level security;
create policy "utilisateur : ses conversations" on public.conversations
  for all to authenticated
  using (user_id = (select auth.uid())
         and private.has_project_role(project_id, array['owner', 'editor', 'viewer']))
  with check (user_id = (select auth.uid())
              and private.has_project_role(project_id, array['owner', 'editor', 'viewer']));

revoke all on public.conversations from anon, authenticated;
grant select, insert, update, delete on public.conversations to authenticated;

-- ════════ 20261230160000_scenarios.sql ════════

-- ARCHI CHAT AI — scénarios (phase 4)
--
-- Les tables et leurs règles d'accès existent depuis le schéma initial. On ajoute ici :
--  1. la création de plusieurs scénarios d'un coup ;
--  2. le choix du scénario principal ;
--  3. la garantie qu'un projet a toujours un scénario principal.

-- Les scénarios d'un projet s'appellent A, B, C…
update public.scenarios set name = 'Scénario A' where is_main and name = 'Programme initial';

create or replace function public.create_project(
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
  values (v_project_id, 'Scénario A', true)
  returning id into v_scenario_id;

  insert into public.program_revisions (scenario_id, number, summary, program)
  values (v_scenario_id, 1, 'Création du projet', p_program)
  returning id into v_revision_id;

  update public.scenarios set current_revision_id = v_revision_id where id = v_scenario_id;
  return v_project_id;
end;
$$;

-- ───────────────── 1. Créer des scénarios ─────────────────

-- `p_scenarios` : liste de { id, name, summary, prompt, program }. Tout est créé, ou rien.
-- Un identifiant déjà enregistré est ignoré : renvoyer la demande ne crée pas de doublon.
create function public.create_scenarios(p_project_id uuid, p_scenarios jsonb)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  v_scenario record;
  v_revision_id uuid;
begin
  -- `for update` : deux créations simultanées passent l'une après l'autre.
  -- Avec les règles RLS, un simple lecteur ne trouve ici aucune ligne.
  perform 1 from public.projects p where p.id = p_project_id for update;
  if not found then
    raise exception 'Projet introuvable ou droits insuffisants.' using errcode = '42501';
  end if;

  for v_scenario in
    select s.id, s.name, s.summary, s.prompt, s.program
    from rows from (
      jsonb_to_recordset(p_scenarios) as (id uuid, name text, summary text, prompt text, program jsonb)
    ) with ordinality as s (id, name, summary, prompt, program, position)
    where not exists (
      select 1 from public.scenarios known where known.id = s.id and known.project_id = p_project_id
    )
    order by s.position
  loop
    -- L'heure réelle, et non celle de la transaction : elle donne l'ordre des scénarios.
    insert into public.scenarios (id, project_id, name, created_at)
    values (v_scenario.id, p_project_id, v_scenario.name, clock_timestamp());

    insert into public.program_revisions (scenario_id, number, summary, prompt, program)
    values (v_scenario.id, 1, v_scenario.summary, v_scenario.prompt, v_scenario.program)
    returning id into v_revision_id;

    update public.scenarios set current_revision_id = v_revision_id where id = v_scenario.id;
  end loop;

  if (select count(*) from public.scenarios s where s.project_id = p_project_id) > 8 then
    raise exception 'Un projet est limité à 8 scénarios.' using errcode = 'PT422';
  end if;
end;
$$;

-- ───────────────── 2. Choisir le scénario principal ─────────────────

create function public.set_main_scenario(p_project_id uuid, p_scenario_id uuid)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  perform 1 from public.projects p where p.id = p_project_id for update;
  if not found or not exists (
    select 1 from public.scenarios s where s.id = p_scenario_id and s.project_id = p_project_id
  ) then
    raise exception 'Scénario introuvable ou droits insuffisants.' using errcode = '42501';
  end if;
  -- Dans cet ordre : il ne peut jamais y avoir deux scénarios principaux.
  update public.scenarios set is_main = false
  where project_id = p_project_id and is_main and id <> p_scenario_id;
  update public.scenarios set is_main = true where id = p_scenario_id and not is_main;
end;
$$;

-- ───────────────── 3. Toujours un scénario principal ─────────────────

-- Sans lui, le projet disparaîtrait des listes. Vérifié à la fin de chaque transaction,
-- donc aussi pour une modification faite directement par l'API.
create function private.check_main_scenario()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.projects p where p.id = old.project_id)
     and not exists (select 1 from public.scenarios s where s.project_id = old.project_id and s.is_main) then
    raise exception 'Un projet doit garder un scénario principal.' using errcode = '23514';
  end if;
  return null;
end;
$$;
revoke all on function private.check_main_scenario() from public;

create constraint trigger scenarios_keep_main
  after update of is_main or delete on public.scenarios
  deferrable initially deferred
  for each row when (old.is_main)
  execute function private.check_main_scenario();

revoke all on function public.create_scenarios(uuid, jsonb) from public, anon;
revoke all on function public.set_main_scenario(uuid, uuid) from public, anon;
grant execute on function public.create_scenarios(uuid, jsonb) to authenticated;
grant execute on function public.set_main_scenario(uuid, uuid) to authenticated;

-- ════════ 20261230200000_documents.sql ════════

-- ARCHI CHAT AI — plans et documents (phase 4 bis)
--
--  1. la table `documents` : une fiche par fichier ;
--  2. l'espace de stockage privé `documents`, où vont les fichiers ;
--  3. les règles d'accès des deux : un client ne voit jamais les fichiers d'un autre.
--
-- Un import se fait en trois temps : l'application réserve une place (fiche « non prête »),
-- le navigateur envoie le fichier avec une autorisation temporaire, puis l'application
-- vérifie ce qui est arrivé et marque la fiche « prête ».

-- ───────────────────────────── 1. Fiches ─────────────────────────────

create table public.documents (
  id uuid primary key,
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  format text not null check (format in ('pdf', 'png', 'jpeg', 'webp')),
  size_bytes bigint not null check (size_bytes between 1 and 52428800),
  is_ready boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index documents_project_id_idx on public.documents (project_id, created_at desc);

alter table public.documents enable row level security;

create policy "membres : lire les documents" on public.documents
  for select to authenticated
  using (private.has_project_role(project_id, array['owner', 'editor', 'viewer']));
create policy "éditeurs : réserver un document" on public.documents
  for insert to authenticated
  with check (private.has_project_role(project_id, array['owner', 'editor'])
              and created_by = (select auth.uid())
              and not is_ready);
create policy "éditeurs : modifier un document" on public.documents
  for update to authenticated
  using (private.has_project_role(project_id, array['owner', 'editor']))
  with check (private.has_project_role(project_id, array['owner', 'editor']));
create policy "éditeurs : supprimer un document" on public.documents
  for delete to authenticated
  using (private.has_project_role(project_id, array['owner', 'editor']));

revoke all on public.documents from anon, authenticated;
grant select, insert, delete on public.documents to authenticated;
grant update (name, size_bytes, is_ready) on public.documents to authenticated;

-- 30 documents par projet : le stockage a un coût.
create function private.limit_documents()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- `for update` : deux imports simultanés passent l'un après l'autre.
  perform 1 from public.projects p where p.id = new.project_id for update;
  if (select count(*) from public.documents d where d.project_id = new.project_id) > 30 then
    raise exception 'Un projet est limité à 30 documents.' using errcode = 'PT422';
  end if;
  return null;
end;
$$;
revoke all on function private.limit_documents() from public;

create trigger documents_limit
  after insert on public.documents
  for each row execute function private.limit_documents();

-- ─────────────────────── 2. Espace de stockage ───────────────────────

-- Privé, 50 Mo par fichier, et seulement les formats que l'application affiche.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 52428800,
        array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ─────────────────────── 3. Règles des fichiers ───────────────────────

-- Un fichier est rangé sous « identifiant du projet / identifiant du document ». Ses droits
-- sont ceux de sa fiche : sans fiche, aucun accès.
create function private.has_document_role(p_path text, p_roles text[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.documents d
    where d.id = case
        when p_path ~ '^[0-9a-f-]{36}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then split_part(p_path, '/', 2)::uuid
      end
      and d.project_id::text = split_part(p_path, '/', 1)
      and private.has_project_role(d.project_id, p_roles)
  );
$$;
revoke all on function private.has_document_role(text, text[]) from public;
grant execute on function private.has_document_role(text, text[]) to authenticated;

create policy "documents : lire un fichier" on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and private.has_document_role(name, array['owner', 'editor', 'viewer']));
create policy "documents : envoyer un fichier" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents' and private.has_document_role(name, array['owner', 'editor']));
-- Aucune règle de modification : un fichier vérifié ne peut plus être remplacé.
create policy "documents : supprimer un fichier" on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents' and private.has_document_role(name, array['owner', 'editor']));

-- Supprimer un projet efface ses fiches, mais pas ses fichiers : l'application les efface
-- d'abord, après avoir vérifié que l'utilisateur a le droit de supprimer le projet.
create function public.can_delete_project(p_project_id uuid)
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select private.has_project_role(p_project_id, array['owner']);
$$;
revoke all on function public.can_delete_project(uuid) from public, anon;
grant execute on function public.can_delete_project(uuid) to authenticated;

-- ════════ 20261231090000_project_commune.sql ════════

-- ARCHI CHAT AI — commune du projet (analyse de marché)
--
-- Le code officiel de la commune, choisi par l'utilisateur, relie un projet aux données publiques.
-- `city` reste le texte libre saisi à la création. Les règles d'accès des projets s'appliquent déjà :
-- on lit la commune comme le reste du projet, et seuls les éditeurs la modifient.

alter table public.projects
  add column commune_code text check (commune_code ~ '^[0-9][0-9AB][0-9]{3}$');

grant update (commune_code) on public.projects to authenticated;

-- ════════ 20270101100000_collaboration.sql ════════

-- ARCHI CHAT AI — travailler à plusieurs sur un même projet
--
--  1. un nom par utilisateur, montré seulement à ceux qui partagent un projet avec lui ;
--  2. des participants : ils ouvrent et modifient UN projet, et rien d'autre de l'organisation ;
--  3. des invitations : un lien qui ne sert qu'une fois, valable 7 jours ;
--  4. la présence : qui est là, et sur quel écran ;
--  5. le budget de l'IA s'applique aussi aux invités.
--
-- Supprimer le projet, inviter et retirer quelqu'un restent réservés au propriétaire.
-- Les fonctions qui lisent au-delà des droits de l'utilisateur sont dans le schéma privé, et
-- vérifient elles-mêmes qui appelle. Celles du schéma public ne font que les appeler.

-- ───────────────────────────── 1. Noms ─────────────────────────────

create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80 and name !~ '[[:cntrl:]]')
);
alter table public.profiles enable row level security;
create policy "utilisateur : son nom" on public.profiles
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
revoke all on public.profiles from anon, authenticated;
grant select, insert (name), update (name) on public.profiles to authenticated;

-- Sans nom choisi, le début de l'adresse e-mail.
create function private.display_name(p_user_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select p.name from public.profiles p where p.user_id = p_user_id),
    (select split_part(u.email, '@', 1) from auth.users u where u.id = p_user_id)
  );
$$;

-- Un compte créé depuis une invitation apporte le nom de la personne.
create or replace function private.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_organization text := left(btrim(coalesce(new.raw_user_meta_data ->> 'organization_name', '')), 120);
  v_name text := left(btrim(regexp_replace(coalesce(new.raw_user_meta_data ->> 'name', ''), '[[:cntrl:]]', ' ', 'g')), 80);
  v_organization_id uuid;
begin
  insert into public.organizations (name)
  values (coalesce(nullif(v_organization, ''), 'Mon organisation'))
  returning id into v_organization_id;
  insert into public.memberships (organization_id, user_id, role)
  values (v_organization_id, new.id, 'owner');
  if v_name <> '' then
    insert into public.profiles (user_id, name) values (new.id, v_name);
  end if;
  return new;
end;
$$;

-- ───────────────────────── 2. Participants ─────────────────────────

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- editor : modifie · viewer : consulte. Jamais « owner » : le projet garde son propriétaire.
  role text not null default 'editor' check (role in ('editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_members_user_id_idx on public.project_members (user_id);

create function private.is_project_member(p_project_id uuid, p_roles text[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.project_members m
    where m.project_id = p_project_id
      and m.user_id = (select auth.uid())
      and m.role = any (p_roles)
  );
$$;

-- Scénarios, versions, plans, fichiers, conversations : toutes leurs règles passent par cette fonction.
create or replace function private.has_project_role(p_project_id uuid, p_roles text[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_project_member(p_project_id, p_roles) or exists (
    select 1 from public.projects p
    where p.id = p_project_id and private.has_role(p.organization_id, p_roles)
  );
$$;

alter policy "membres : lire les projets" on public.projects
  using (private.has_role(organization_id, array['owner', 'editor', 'viewer'])
         or private.is_project_member(id, array['editor', 'viewer']));
alter policy "éditeurs : modifier un projet" on public.projects
  using (private.has_role(organization_id, array['owner', 'editor'])
         or private.is_project_member(id, array['editor']))
  with check (private.has_role(organization_id, array['owner', 'editor'])
              or private.is_project_member(id, array['editor']));

alter table public.project_members enable row level security;
-- Aucune règle d'ajout : on ne devient participant qu'en acceptant une invitation.
create policy "participants : se voir entre eux" on public.project_members
  for select to authenticated
  using (private.has_project_role(project_id, array['owner', 'editor', 'viewer']));
create policy "propriétaires : retirer quelqu'un ; participants : quitter" on public.project_members
  for delete to authenticated
  using (user_id = (select auth.uid()) or private.has_project_role(project_id, array['owner']));
revoke all on public.project_members from anon, authenticated;
grant select, delete on public.project_members to authenticated;

-- Tous ceux qui ont accès au projet, par l'organisation ou par une invitation.
create function private.project_access(p_project_id uuid)
returns table (user_id uuid, role text, since timestamptz)
language sql stable security definer set search_path = ''
as $$
  select distinct on (a.user_id) a.user_id, a.role, a.created_at
  from (
    select m.user_id, m.role, m.created_at
    from public.projects p join public.memberships m on m.organization_id = p.organization_id
    where p.id = p_project_id
    union all
    select m.user_id, m.role, m.created_at from public.project_members m where m.project_id = p_project_id
  ) a
  order by a.user_id, array_position(array['owner', 'editor', 'viewer'], a.role);
$$;

-- Les personnes du projet, et les auteurs d'anciennes versions qui n'y sont plus (`role` nul).
-- L'adresse n'est montrée qu'au propriétaire : un nom se choisit librement, une adresse est vérifiée.
create function private.project_people(p_project_id uuid)
returns table (user_id uuid, name text, email text, role text, since timestamptz)
language sql stable security definer set search_path = ''
as $$
  with access as (select * from private.project_access(p_project_id)),
  people as (
    select a.user_id, a.role, a.since from access a
    union all
    select distinct r.created_by, null::text, null::timestamptz
    from public.scenarios s join public.program_revisions r on r.scenario_id = s.id
    where s.project_id = p_project_id
      and r.created_by is not null
      and r.created_by not in (select a.user_id from access a)
  )
  select p.user_id, private.display_name(p.user_id),
    case when p.user_id = (select auth.uid()) or private.has_project_role(p_project_id, array['owner'])
      then (select u.email from auth.users u where u.id = p.user_id) end,
    p.role, p.since
  from people p
  where private.has_project_role(p_project_id, array['owner', 'editor', 'viewer'])
  order by p.role is distinct from 'owner', p.since;
$$;

-- Les projets partagés de l'utilisateur : à qui ils sont, et avec combien d'autres personnes.
create function private.shared_projects()
returns table (project_id uuid, is_guest boolean, owner_name text, others integer)
language sql stable security definer set search_path = ''
as $$
  with mine as (
    select p.id, p.organization_id, false as is_guest
    from public.projects p join public.memberships m on m.organization_id = p.organization_id
    where m.user_id = (select auth.uid())
    union all
    select p.id, p.organization_id, true
    from public.project_members pm join public.projects p on p.id = pm.project_id
    where pm.user_id = (select auth.uid())
      and not exists (
        select 1 from public.memberships m
        where m.organization_id = p.organization_id and m.user_id = (select auth.uid())
      )
  )
  select mine.id, mine.is_guest,
    (select private.display_name(m.user_id) from public.memberships m
     where m.organization_id = mine.organization_id and m.role = 'owner'
     order by m.created_at limit 1),
    people.others
  from mine
  cross join lateral (select count(*)::integer - 1 as others from private.project_access(mine.id)) people
  where people.others > 0;
$$;

-- ───────────────────────── 3. Invitations ─────────────────────────

create table public.project_invitations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  -- Pour qui : le propriétaire s'y retrouve, et le nom est proposé à l'invité.
  guest text not null check (char_length(btrim(guest)) between 1 and 80 and guest !~ '[[:cntrl:]]'),
  -- Empreinte du lien (SHA-256). Le lien lui-même n'est enregistré nulle part.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_by uuid references auth.users (id) on delete cascade
);
create index project_invitations_project_id_idx on public.project_invitations (project_id);
create index project_invitations_created_by_idx on public.project_invitations (created_by);
create index project_invitations_accepted_by_idx on public.project_invitations (accepted_by);

alter table public.project_invitations enable row level security;
create policy "propriétaires : voir les invitations" on public.project_invitations
  for select to authenticated
  using (private.has_project_role(project_id, array['owner']));
create policy "propriétaires : inviter" on public.project_invitations
  for insert to authenticated
  with check (private.has_project_role(project_id, array['owner']) and created_by = (select auth.uid()));
create policy "propriétaires : annuler une invitation" on public.project_invitations
  for delete to authenticated
  using (private.has_project_role(project_id, array['owner']));
revoke all on public.project_invitations from anon, authenticated;
grant select (id, project_id, guest, created_at, expires_at, accepted_by), delete on public.project_invitations to authenticated;
grant insert (project_id, guest, token_hash) on public.project_invitations to authenticated;

-- 10 personnes par projet, invitations en attente comprises.
create function private.limit_invitations()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- `for update` : deux invitations simultanées passent l'une après l'autre.
  perform 1 from public.projects p where p.id = new.project_id for update;
  delete from public.project_invitations i where i.project_id = new.project_id and i.expires_at <= now();
  if (select count(*) from public.project_members m where m.project_id = new.project_id)
     + (select count(*) from public.project_invitations i where i.project_id = new.project_id and i.accepted_by is null) > 10 then
    raise exception 'Un projet est limité à 10 invités.' using errcode = 'PT422';
  end if;
  return null;
end;
$$;
create trigger project_invitations_limit
  after insert on public.project_invitations
  for each row execute function private.limit_invitations();

-- L'invitation que désigne un lien. Sans résultat si le lien est inconnu, annulé, trop ancien ou déjà utilisé.
create function private.open_invitation(p_token text)
returns table (id uuid, project_id uuid, guest text, created_by uuid, has_access boolean)
language sql stable security definer set search_path = ''
as $$
  select i.id, i.project_id, i.guest, i.created_by, a.has_access
  from public.project_invitations i
  cross join lateral (
    select private.has_project_role(i.project_id, array['owner', 'editor', 'viewer']) as has_access
  ) a
  where i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
    and i.expires_at > now()
    and (i.accepted_by is null or (i.accepted_by = (select auth.uid()) and a.has_access));
$$;

-- Ce que voit la personne qui ouvre le lien, avec ou sans compte : le projet, et qui l'invite.
create function private.invitation_preview(p_token text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'project', p.name,
    'inviter', private.display_name(i.created_by),
    'guest', i.guest,
    -- Déjà participant : il suffit d'ouvrir le projet.
    'joined_project_id', case when i.has_access then i.project_id end
  )
  from private.open_invitation(p_token) i join public.projects p on p.id = i.project_id;
$$;

-- Accepte l'invitation au nom de l'utilisateur connecté. Rend le projet, ou rien si le lien n'est plus valable.
create function private.accept_invitation(p_token text, p_name text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_invitation record;
  v_name text := btrim(p_name);
begin
  if (select auth.uid()) is null then
    raise exception 'Connexion requise.' using errcode = '42501';
  end if;
  -- Deux personnes qui ouvrent le même lien en même temps : une seule entre.
  perform 1 from public.project_invitations i
  where i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  for update;
  select * into v_invitation from private.open_invitation(p_token);
  if not found then
    return null;
  end if;
  if v_name <> '' then
    insert into public.profiles (user_id, name) values ((select auth.uid()), v_name)
    on conflict (user_id) do update set name = excluded.name;
  end if;
  -- Le propriétaire qui essaie son propre lien ne l'use pas.
  if not v_invitation.has_access then
    insert into public.project_members (project_id, user_id) values (v_invitation.project_id, (select auth.uid()));
    update public.project_invitations set accepted_by = (select auth.uid()) where id = v_invitation.id;
  end if;
  return v_invitation.project_id;
end;
$$;

-- Un invité arrive pour un projet précis : la démonstration ne s'ajoute pas à sa liste.
create or replace function public.seed_demo_project(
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
    and not exists (select 1 from public.project_members m where m.user_id = (select auth.uid()))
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

-- ─────────────────────────── 4. Présence ───────────────────────────

-- Aucun droit ni aucune règle : seule la fonction ci-dessous lit et écrit cette table.
create table public.project_presence (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- L'écran ouvert, en toutes lettres : « Terrain », « Logement A104 ».
  place text not null check (char_length(place) between 1 and 120),
  seen_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_presence_user_id_idx on public.project_presence (user_id);
alter table public.project_presence enable row level security;
revoke all on public.project_presence from anon, authenticated;

-- Appelée toutes les quelques secondes par un projet ouvert : signale l'utilisateur, et dit qui d'autre
-- est là et ce qui est enregistré maintenant (les références seulement, pas les programmes).
-- `p_place` nul : l'utilisateur s'en va. Sans résultat s'il n'a plus accès au projet.
create function private.project_pulse(p_project_id uuid, p_place text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.has_project_role(p_project_id, array['owner', 'editor', 'viewer']) then
    return null;
  end if;
  if coalesce(p_place, '') = '' then
    delete from public.project_presence pp where pp.project_id = p_project_id and pp.user_id = (select auth.uid());
  else
    insert into public.project_presence (project_id, user_id, place)
    values (p_project_id, (select auth.uid()), left(p_place, 120))
    on conflict (project_id, user_id) do update set place = excluded.place, seen_at = now();
  end if;
  return (
    select jsonb_build_object(
      'name', p.name,
      'city', p.city,
      'scenarios', (
        select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'is_main', s.is_main, 'revision_id', s.current_revision_id)
          order by s.created_at, s.id), '[]')
        from public.scenarios s where s.project_id = p.id and s.current_revision_id is not null
      ),
      'documents', (
        select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) order by d.id), '[]')
        from public.documents d where d.project_id = p.id and d.is_ready
      ),
      'people', (select jsonb_agg(a.user_id order by a.user_id) from private.project_access(p.id) a),
      -- Une personne partie sans prévenir disparaît au bout de 45 secondes.
      'present', (
        select coalesce(jsonb_agg(jsonb_build_object('id', pp.user_id, 'name', private.display_name(pp.user_id), 'place', pp.place)
          order by a.since, pp.user_id), '[]')
        from public.project_presence pp
        join private.project_access(p.id) a on a.user_id = pp.user_id
        where pp.project_id = p.id
          and pp.user_id <> (select auth.uid())
          and pp.seen_at > now() - interval '45 seconds'
      )
    )
    from public.projects p where p.id = p_project_id
  );
end;
$$;

-- ─────────────────────── 5. Budget de l'IA ───────────────────────

-- Un appel d'un invité compte dans le budget de l'organisation qui possède le projet.
alter policy "éditeurs : déclarer un appel" on public.ai_usage
  with check (
    user_id = (select auth.uid())
    and private.has_project_role(project_id, array['owner', 'editor'])
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.organization_id = ai_usage.organization_id
    )
  );

-- Un invité ne lit pas le détail des appels de l'organisation, mais le total du mois doit pouvoir
-- l'arrêter : sans lui, le plafond des dépenses ne s'appliquerait pas à ses demandes.
create function private.ai_usage_status(p_project_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'month_calls', count(*) filter (where u.created_at >= date_trunc('month', now(), 'UTC')),
    'month_cost_usd',
      coalesce(sum(u.cost_usd) filter (where u.created_at >= date_trunc('month', now(), 'UTC')), 0),
    'recent_calls',
      count(*) filter (where u.created_at > now() - interval '1 minute' and u.user_id = (select auth.uid())),
    'allowed', p_project_id is not null and private.has_project_role(p_project_id, array['owner', 'editor'])
  )
  from public.ai_usage u
  where u.created_at >= least(date_trunc('month', now(), 'UTC'), now() - interval '1 minute')
    and u.organization_id in (
      select m.organization_id from public.memberships m
      where p_project_id is null and m.user_id = (select auth.uid())
      union all
      select p.organization_id from public.projects p
      where p.id = p_project_id and private.has_project_role(p.id, array['owner', 'editor', 'viewer'])
    );
$$;
create or replace function public.ai_usage_status(p_project_id uuid default null)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select private.ai_usage_status(p_project_id);
$$;

-- ─────────────────── Opérations appelées par l'application ───────────────────

create function public.project_people(p_project_id uuid)
returns table (user_id uuid, name text, email text, role text, since timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.project_people(p_project_id); $$;

create function public.shared_projects()
returns table (project_id uuid, is_guest boolean, owner_name text, others integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.shared_projects(); $$;

create function public.project_pulse(p_project_id uuid, p_place text)
returns jsonb
language sql security invoker set search_path = ''
as $$ select private.project_pulse(p_project_id, p_place); $$;

create function public.accept_invitation(p_token text, p_name text default null)
returns uuid
language sql security invoker set search_path = ''
as $$ select private.accept_invitation(p_token, p_name); $$;

create function public.invitation_preview(p_token text)
returns jsonb
language sql stable security invoker set search_path = ''
as $$ select private.invitation_preview(p_token); $$;

revoke all on function public.project_people(uuid) from public, anon;
revoke all on function public.shared_projects() from public, anon;
revoke all on function public.project_pulse(uuid, text) from public, anon;
revoke all on function public.accept_invitation(text, text) from public, anon;
revoke all on function public.invitation_preview(text) from public;
grant execute on function public.project_people(uuid) to authenticated;
grant execute on function public.shared_projects() to authenticated;
grant execute on function public.project_pulse(uuid, text) to authenticated;
grant execute on function public.accept_invitation(text, text) to authenticated;

-- Le schéma privé : d'abord plus rien pour personne, puis seulement ce que l'application et les règles utilisent.
revoke all on all functions in schema private from public;
grant execute on function private.is_project_member(uuid, text[]) to authenticated;
grant execute on function private.project_people(uuid) to authenticated;
grant execute on function private.shared_projects() to authenticated;
grant execute on function private.project_pulse(uuid, text) to authenticated;
grant execute on function private.accept_invitation(text, text) to authenticated;
grant execute on function private.ai_usage_status(uuid) to authenticated;
-- Une seule fonction s'ouvre sans compte : elle ne répond qu'à qui possède un lien valable.
grant usage on schema private to anon;
grant execute on function private.invitation_preview(text) to anon, authenticated;
grant execute on function public.invitation_preview(text) to anon, authenticated;

-- ════════ Comptes créés avant l'installation ════════

-- L'organisation est créée à l'inscription : ces comptes n'en ont pas encore.
do $$
declare
  v_user record;
  v_organization_id uuid;
begin
  for v_user in
    select u.id, left(btrim(coalesce(u.raw_user_meta_data ->> 'organization_name', '')), 120) as name
    from auth.users u
    where not exists (select 1 from public.memberships m where m.user_id = u.id)
  loop
    insert into public.organizations (name)
    values (coalesce(nullif(v_user.name, ''), 'Mon organisation'))
    returning id into v_organization_id;
    insert into public.memberships (organization_id, user_id, role)
    values (v_organization_id, v_user.id, 'owner');
  end loop;
end;
$$;

-- L'application voit les nouvelles tables sans attendre.
notify pgrst, 'reload schema';

select 'Installation terminée' as resultat;
