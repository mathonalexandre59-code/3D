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
