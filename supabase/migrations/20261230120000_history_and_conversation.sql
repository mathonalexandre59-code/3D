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
