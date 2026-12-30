-- ARCHI CHAT AI — commune du projet (analyse de marché)
--
-- Le code officiel de la commune, choisi par l'utilisateur, relie un projet aux données publiques.
-- `city` reste le texte libre saisi à la création. Les règles d'accès des projets s'appliquent déjà :
-- on lit la commune comme le reste du projet, et seuls les éditeurs la modifient.

alter table public.projects
  add column commune_code text check (commune_code ~ '^[0-9][0-9AB][0-9]{3}$');

grant update (commune_code) on public.projects to authenticated;
