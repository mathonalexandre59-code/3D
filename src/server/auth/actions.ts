"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { storageMode } from "../config";
import { filesToInstall } from "../installation";
import { newDemoProject, projectRepository } from "../projects";
import { createSupabaseClient } from "../supabase";

export interface AuthState {
  error?: string;
  notice?: string;
  /** Saisies à remettre dans le formulaire après un refus. */
  email?: string;
  organization?: string;
}

const credentials = z.object({
  email: z.string().trim().pipe(z.email("Cette adresse e-mail n'est pas valide.")),
  password: z.string().min(1, "Indiquez votre mot de passe.").max(72, "Mot de passe trop long."),
});

const registration = credentials.extend({
  password: z
    .string()
    .min(10, "Choisissez un mot de passe d'au moins 10 caractères.")
    .max(72, "Mot de passe trop long (72 caractères maximum)."),
  organization: z.string().trim().min(1, "Indiquez le nom de votre organisation.").max(120),
});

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
  await seedDemoProject();
  redirect("/projets");
}

export async function signUp(_: AuthState, form: FormData): Promise<AuthState> {
  if (storageMode() !== "supabase") redirect("/projets");
  const email = String(form.get("email") ?? "");
  const organization = String(form.get("organization") ?? "");
  const input = registration.safeParse({
    email,
    password: form.get("password"),
    organization,
  });
  if (!input.success) return { email, organization, error: input.error.issues[0].message };

  const supabase = await createSupabaseClient();
  // C'est la base qui crée l'organisation à l'inscription : un compte ouvert trop tôt n'en aurait jamais.
  if ((await filesToInstall(supabase)).length > 0) {
    return { email, organization, error: "La base de données n'est pas encore installée. Aucun compte n'a été créé." };
  }
  const origin = (await headers()).get("origin");
  const { data, error } = await supabase.auth.signUp({
    email: input.data.email,
    password: input.data.password,
    options: {
      data: { organization_name: input.data.organization },
      emailRedirectTo: origin ? `${origin}/auth/callback` : undefined,
    },
  });
  if (error) return { ...failure(error.code, email), organization };
  if (!data.session) {
    return {
      notice: `Presque terminé : un e-mail vient d'être envoyé à ${input.data.email}. Ouvrez le lien qu'il contient, dans ce même navigateur, puis connectez-vous.`,
    };
  }
  await seedDemoProject();
  redirect("/projets");
}

export async function signOut() {
  if (storageMode() === "supabase") {
    const supabase = await createSupabaseClient();
    await supabase.auth.signOut({ scope: "local" });
  }
  redirect("/connexion");
}
