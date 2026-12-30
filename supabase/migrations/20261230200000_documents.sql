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
