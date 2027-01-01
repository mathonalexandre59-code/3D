"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { personNameSchema } from "@/domain/team";
import { storageMode } from "../config";
import { filesToInstall } from "../installation";
import { newDemoProject, projectRepository } from "../projects";
import { createSupabaseClient } from "../supabase";
import { enterInvitedProject, rememberInvitation } from "../team/invitation";
import { comesFromResetLink, requireSession } from "./session";

export interface AuthState {
  error?: string;
  notice?: string;
  /** Saisies à remettre dans le formulaire après un refus. */
  email?: string;
  organization?: string;
  name?: string;
}

const emailSchema = z.string().trim().pipe(z.email("Cette adresse e-mail n'est pas valide."));
const newPasswordSchema = z
  .string()
  .min(10, "Choisissez un mot de passe d'au moins 10 caractères.")
  .max(72, "Mot de passe trop long (72 caractères maximum).");

const credentials = z.object({
  email: emailSchema,
  password: z.string().min(1, "Indiquez votre mot de passe.").max(72, "Mot de passe trop long."),
});

const registration = credentials.extend({
  password: newPasswordSchema,
  organization: z.string().trim().min(1, "Indiquez le nom de votre organisation.").max(120),
});
/** Une personne invitée rejoint un projet qui existe : son nom suffit. */
const guestRegistration = credentials.extend({ password: newPasswordSchema, name: personNameSchema });

const MESSAGES: Record<string, string> = {
  invalid_credentials: "E-mail ou mot de passe incorrect.",
  email_not_confirmed: "Confirmez d'abord votre adresse grâce au lien reçu par e-mail.",
  user_already_exists: "Un compte existe déjà avec cette adresse. Connectez-vous.",
  weak_password: "Ce mot de passe est trop simple. Choisissez-en un plus long.",
  over_email_send_rate_limit: "Trop d'e-mails envoyés. Patientez quelques minutes.",
  email_address_invalid: "Cette adresse e-mail est refusée. Utilisez une adresse qui existe vraiment.",
  email_address_not_authorized:
    "Pour l'instant, les e-mails ne partent que vers l'équipe du projet Supabase. Utilisez l'adresse de ce compte.",
  over_request_rate_limit: "Trop de tentatives. Patientez quelques minutes.",
  signup_disabled: "La création de compte est désactivée.",
  same_password: "C'est déjà votre mot de passe actuel. Choisissez-en un autre.",
  reauthentication_needed: "Par sécurité, déconnectez-vous, puis utilisez « Mot de passe oublié ? ».",
};

function failure(code: string | undefined, email: string): AuthState {
  if (!code || !(code in MESSAGES)) console.error("[auth] erreur inattendue :", code);
  return {
    email,
    error: MESSAGES[code ?? ""] ?? "Le service de connexion ne répond pas. Réessayez dans un instant.",
  };
}

async function seedDemoProject() {
  // La démo est un confort : si sa création échoue, la connexion doit aboutir quand même.
  try {
    await (await projectRepository()).seedDemo(newDemoProject());
  } catch (error) {
    console.error("[projets] création de la démonstration impossible :", error);
  }
}

export async function signIn(_: AuthState, form: FormData): Promise<AuthState> {
  if (storageMode() !== "supabase") redirect("/projets");
  const email = String(form.get("email") ?? "");
  const input = credentials.safeParse({ email, password: form.get("password") });
  if (!input.success) return { email, error: input.error.issues[0].message };

  const supabase = await createSupabaseClient();
  const { error } = await supabase.auth.signInWithPassword(input.data);
  if (error) return failure(error.code, email);
  await enterInvitedProject(String(form.get("invitation") ?? ""));
  await seedDemoProject();
  redirect("/projets");
}

/** Avec le champ « invitation », le compte est celui d'un invité : il entre aussitôt dans le projet. */
export async function signUp(_: AuthState, form: FormData): Promise<AuthState> {
  if (storageMode() !== "supabase") redirect("/projets");
  const read = (field: string) => String(form.get(field) ?? "");
  const [email, organization, name, invitation] = ["email", "organization", "name", "invitation"].map(read);
  const typed = { email, organization, name };
  const input = invitation ? guestRegistration.safeParse({ email, password: form.get("password"), name }) : registration.safeParse({ email, password: form.get("password"), organization });
  if (!input.success) return { ...typed, error: input.error.issues[0].message };

  const supabase = await createSupabaseClient();
  // C'est la base qui crée l'organisation à l'inscription : un compte ouvert trop tôt n'en aurait jamais.
  if ((await filesToInstall(supabase)).length > 0) {
    return { ...typed, error: "La base de données n'est pas encore installée. Aucun compte n'a été créé." };
  }
  const origin = (await headers()).get("origin");
  const { data, error } = await supabase.auth.signUp({
    email: input.data.email,
    password: input.data.password,
    options: {
      data: "name" in input.data ? { name: input.data.name } : { organization_name: input.data.organization },
      emailRedirectTo: origin ? `${origin}/auth/callback` : undefined,
    },
  });
  if (error) return { ...typed, ...failure(error.code, email) };
  if (!data.session) {
    if (invitation) await rememberInvitation(invitation, input.data.email);
    return {
      notice: invitation
        ? `Presque terminé : un e-mail vient d'être envoyé à ${input.data.email}. Ouvrez le lien qu'il contient, dans ce même navigateur : le projet s'ouvrira. Rien reçu ? Regardez dans les courriers indésirables, ou connectez-vous si vous avez déjà un compte.`
        : `Presque terminé : un e-mail vient d'être envoyé à ${input.data.email}. Ouvrez le lien qu'il contient, dans ce même navigateur, puis connectez-vous.`,
    };
  }
  await enterInvitedProject(invitation);
  await seedDemoProject();
  redirect("/projets");
}

/** Envoie un lien pour choisir un nouveau mot de passe. */
export async function requestPasswordReset(_: AuthState, form: FormData): Promise<AuthState> {
  if (storageMode() !== "supabase") redirect("/projets");
  const email = String(form.get("email") ?? "");
  const input = emailSchema.safeParse(email);
  if (!input.success) return { email, error: input.error.issues[0].message };
  const origin = (await headers()).get("origin");
  const supabase = await createSupabaseClient();
  const { error } = await supabase.auth.resetPasswordForEmail(input.data, { redirectTo: origin ? `${origin}/auth/callback` : undefined });
  if (error) return failure(error.code, email);
  // Supabase ne dit pas si l'adresse a un compte : la réponse ne le prétend pas non plus.
  return {
    notice: `Si un compte existe pour ${input.data}, un e-mail vient de lui être envoyé. Ouvrez le lien qu'il contient, dans ce même navigateur. Rien reçu ? Regardez dans les courriers indésirables.`,
  };
}

/** Change le mot de passe. Sans le lien reçu par e-mail, il faut connaître l'actuel. */
export async function changePassword(_: AuthState, form: FormData): Promise<AuthState> {
  const { mode, email } = await requireSession();
  if (mode !== "supabase" || !email) redirect("/projets");
  const password = newPasswordSchema.safeParse(form.get("password"));
  if (!password.success) return { error: password.error.issues[0].message };
  if (form.get("password") !== form.get("confirmation")) return { error: "Les deux mots de passe sont différents." };

  const supabase = await createSupabaseClient();
  if (!(await comesFromResetLink())) {
    const { error } = await supabase.auth.signInWithPassword({ email, password: String(form.get("current") ?? "") });
    if (error) return error.code === "invalid_credentials" ? { error: "Le mot de passe actuel est incorrect." } : failure(error.code, email);
  }
  const { error } = await supabase.auth.updateUser({ password: password.data });
  if (error) return failure(error.code, email);
  // Un mot de passe change souvent après un doute : les autres appareils doivent se reconnecter.
  await supabase.auth.signOut({ scope: "others" }).catch((e) => console.error("[auth] autres sessions non fermées :", e));
  return { notice: "Votre mot de passe est changé. Vos autres appareils devront se reconnecter." };
}

async function closeSession() {
  if (storageMode() === "supabase") await (await createSupabaseClient()).auth.signOut({ scope: "local" });
}

export async function signOut() {
  await closeSession();
  redirect("/connexion");
}

/** Une invitation ouverte avec le mauvais compte : se déconnecte, et revient sur la même page. */
export async function changeAccount(token: string) {
  await closeSession();
  redirect(`/invitation/${encodeURIComponent(token)}`);
}
