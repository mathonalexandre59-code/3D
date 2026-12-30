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
