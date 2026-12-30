// Réunit les fichiers de `supabase/migrations` dans `supabase/installation.sql`, à copier en une
// seule fois dans une base Supabase vide. À relancer après l'ajout d'un fichier : npm run db:installation
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const folder = path.join(root, "supabase", "migrations");

export function installationScript() {
  const files = readdirSync(folder).sort();
  return `-- ARCHI CHAT AI : installation complète, pour une base Supabase VIDE.
-- À coller en entier dans « SQL Editor », puis « Run ». Une erreur annule tout : rien n'est fait à moitié.
-- Ce fichier est produit par « npm run db:installation ». Ne le modifiez pas à la main.

do $$
begin
  if to_regclass('public.projects') is not null then
    raise exception 'La base est déjà installée. Rien n''a été modifié.';
  end if;
end;
$$;

${files.map((file) => `-- ════════ ${file} ════════\n\n${readFileSync(path.join(folder, file), "utf8").trim()}\n`).join("\n")}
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
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(path.join(root, "supabase", "installation.sql"), installationScript());
}
