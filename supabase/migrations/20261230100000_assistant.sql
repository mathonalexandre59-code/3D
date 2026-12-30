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
