#!/usr/bin/env bash
# Démarre le mini-Supabase, installe la base, puis exécute la commande donnée.
# Exemple : tests/stack/run.sh npx vitest run --project integration
set -euo pipefail
tries=0
root="$(cd "$(dirname "$0")/../.." && pwd)"
# Chemin complet : l'arrêt doit fonctionner quel que soit le dossier courant.
compose() { docker compose --file "$root/tests/stack/docker-compose.yml" "$@"; }
# `|| true` : un arrêt imparfait ne doit pas masquer le résultat des tests.
stop() { compose down --volumes --timeout 1 >/dev/null 2>&1 || true; }

stop
trap stop EXIT
compose up --detach --quiet-pull
sql() { compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 -q "$@"; }

# L'authentification et le stockage créent eux-mêmes leurs tables au démarrage.
for address in 54399/auth/v1/health 54399/storage/v1/status 54397/auth/v1/health; do
  until curl -fsS "http://127.0.0.1:$address" >/dev/null 2>&1; do
    ((++tries > 90)) && { compose logs auth storage | tail -40; exit 1; }
    sleep 0.5
  done
done
# Un compte ouvert trop tôt : l'installation doit lui donner son organisation.
curl -fsS -o /dev/null -H 'Content-Type: application/json' http://127.0.0.1:54399/auth/v1/signup \
  -d '{"email":"avant-installation@example.com","password":"un-mot-de-passe-de-test","data":{"organization_name":"Pionniers"}}'
# Le fichier que l'on colle dans Supabase, en une seule fois comme là-bas.
sql --single-transaction --output /dev/null < "$root/supabase/installation.sql"
# Propre aux tests : rejoindre une organisation avec un rôle donné (l'application n'invite que sur un
# projet, et aucune règle ne permet de s'ajouter soi-même), et vieillir un projet d'une semaine.
sql <<'SQL'
create function public.test_join(p_organization_id uuid, p_role text) returns void
language sql security definer set search_path = '' as $$
  insert into public.memberships (organization_id, user_id, role) values (p_organization_id, auth.uid(), p_role);
$$;
create function public.test_week_later(p_project_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.project_invitations set expires_at = expires_at - interval '7 days' where project_id = p_project_id;
  update public.project_presence set seen_at = seen_at - interval '7 days' where project_id = p_project_id;
$$;
SQL
sql -c "notify pgrst, 'reload schema'"
until curl -fsS -o /dev/null http://127.0.0.1:54399/rest/v1/ 2>/dev/null; do sleep 0.3; done

# Clé publique : un jeton signé portant le rôle « anon », comme chez Supabase.
key="$(node -e '
  const { createHmac } = require("node:crypto");
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ role: "anon", exp: 4102444800 })}`;
  const secret = "test-secret-with-at-least-32-characters";
  console.log(`${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`);
')"
cd "$root"
SUPABASE_URL=http://127.0.0.1:54399 SUPABASE_PUBLISHABLE_KEY="$key" "$@"
