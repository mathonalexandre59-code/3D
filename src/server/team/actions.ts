"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { failure, type Failure } from "@/domain/projects";
import { MAX_GUESTS, personNameSchema, type Team } from "@/domain/team";
import { requireSession } from "../auth/session";
import { teamStore } from "./index";
import type { SupabaseTeamStore } from "./store";

/** L'équipe, à jour. `token` : le secret d'un lien qui vient d'être créé, montré une seule fois. */
export type TeamResult = { status: "saved"; team: Team; token?: string } | Failure;

const INVALID = failure("Cette demande n'est pas valide.");
const NOT_OWNER = failure("Seul le propriétaire du projet peut le faire.");
const isId = (id: unknown) => z.uuid().safeParse(id).success;

async function run(projectId: string, operation: (store: SupabaseTeamStore) => Promise<{ token?: string } | Failure>): Promise<TeamResult> {
  await requireSession();
  if (!isId(projectId)) return INVALID;
  try {
    const store = await teamStore();
    if (!store) return failure("Partager un projet demande des comptes utilisateurs, qui ne sont pas activés ici.");
    const done = await operation(store);
    return "status" in done ? done : { status: "saved", team: await store.team(projectId), ...done };
  } catch (error) {
    console.error("[équipe] opération impossible :", error);
    return failure("L'enregistrement a échoué. Rien n'a été modifié : réessayez.");
  }
}

/** Crée un lien d'invitation pour `guest`. `myName` : comment l'invité verra l'utilisateur, s'il ne l'a pas encore dit. */
export async function inviteGuest(projectId: string, guest: string, myName: string | null): Promise<TeamResult> {
  const names = z.object({ guest: personNameSchema, myName: personNameSchema.nullable() }).safeParse({ guest, myName });
  if (!names.success) return failure(names.error.issues[0].message);
  return run(projectId, async (store) => {
    if (names.data.myName) await store.setName(names.data.myName);
    const invitation = await store.invite(projectId, names.data.guest);
    if (invitation === "forbidden") return NOT_OWNER;
    if (invitation === "limit") return failure(`Un projet est limité à ${MAX_GUESTS} invités. Retirez une personne ou annulez une invitation.`);
    return invitation;
  });
}

export async function cancelInvitation(projectId: string, invitationId: string): Promise<TeamResult> {
  if (!isId(invitationId)) return INVALID;
  return run(projectId, async (store) => {
    await store.cancelInvitation(projectId, invitationId);
    return {};
  });
}

export async function removePerson(projectId: string, userId: string): Promise<TeamResult> {
  if (!isId(userId)) return INVALID;
  return run(projectId, async (store) => {
    await store.remove(projectId, userId);
    return {};
  });
}

/** L'utilisateur quitte un projet que l'on a partagé avec lui. */
export async function leaveProject(projectId: string): Promise<{ error?: string }> {
  await requireSession();
  if (!isId(projectId)) return { error: INVALID.message };
  try {
    const store = await teamStore();
    if (!store || !(await store.remove(projectId, await store.me()))) return { error: "Ce projet n'est plus partagé avec vous." };
  } catch (error) {
    console.error("[équipe] départ impossible :", error);
    return { error: "La demande a échoué. Réessayez." };
  }
  revalidatePath("/projets");
  return {};
}

export interface NameState {
  error?: string;
  notice?: string;
  name?: string;
}

/** Le nom que voient les collègues, depuis « Paramètres ». */
export async function changeMyName(_: NameState, form: FormData): Promise<NameState> {
  await requireSession();
  const name = String(form.get("name") ?? "");
  const parsed = personNameSchema.safeParse(name);
  if (!parsed.success) return { name, error: parsed.error.issues[0].message };
  try {
    await (await teamStore())?.setName(parsed.data);
  } catch (error) {
    console.error("[équipe] nom non enregistré :", error);
    return { name, error: "L'enregistrement a échoué. Réessayez." };
  }
  revalidatePath("/", "layout");
  return { name: parsed.data, notice: "C'est enregistré." };
}

/** Le visiteur, déjà connecté, accepte une invitation. */
export async function joinProject(_: NameState, form: FormData): Promise<NameState> {
  await requireSession();
  const [token, name] = [String(form.get("invitation") ?? ""), String(form.get("name") ?? "")];
  const parsed = personNameSchema.safeParse(name);
  if (!parsed.success) return { name, error: parsed.error.issues[0].message };
  let projectId: string | null;
  try {
    projectId = (await (await teamStore())?.accept(token, parsed.data)) ?? null;
  } catch (error) {
    console.error("[équipe] invitation non acceptée :", error);
    return { name, error: "La demande a échoué. Réessayez dans un instant." };
  }
  if (!projectId) return { name, error: "Ce lien n'est plus valable. Demandez-en un nouveau à la personne qui vous invite." };
  revalidatePath("/", "layout");
  redirect(`/projets/${projectId}`);
}
