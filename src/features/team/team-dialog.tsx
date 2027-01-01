"use client";

import { Check, Copy, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { formatDate } from "@/components/format-date";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { INVITATION_DAYS, activePeople, isOwner, type Person, type Present, type Team } from "@/domain/team";
import { cancelInvitation, inviteGuest, leaveProject, removePerson, type TeamResult } from "@/server/team/actions";
import { Avatar } from "./avatar";

const OFFLINE: TeamResult = { status: "error", message: "La connexion a échoué. Vérifiez votre réseau, puis réessayez." };
const ROLES = { owner: "Propriétaire", editor: "Peut tout modifier", viewer: "Peut seulement consulter" };

/** Qui participe au projet et, pour son propriétaire, inviter ou retirer quelqu'un. */
export function TeamDialog({
  projectId,
  team,
  present,
  onChange,
  onClose,
}: {
  projectId: string;
  team: Team;
  present: readonly Present[];
  onChange: (team: Team) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  /** Le lien qui vient d'être créé. Il ne peut plus être retrouvé ensuite. */
  const [created, setCreated] = useState<{ guest: string; address: string } | null>(null);
  /** La personne que l'on s'apprête à retirer, ou soi-même pour quitter le projet. */
  const [leaving, setLeaving] = useState<string | null>(null);
  useEffect(() => dialog.current?.showModal(), []);

  const owns = isOwner(team);
  const people = activePeople(team.people);

  const run = (operation: () => Promise<TeamResult>, onDone?: (result: Extract<TeamResult, { status: "saved" }>) => void) =>
    startTransition(async () => {
      setError(null);
      const result = await operation().catch(() => OFFLINE);
      if (result.status === "error") return setError(result.message);
      onChange(result.team);
      setLeaving(null);
      onDone?.(result);
    });
  const leave = () =>
    startTransition(async () => {
      const result = await leaveProject(projectId).catch(() => ({ error: "La connexion a échoué. Vérifiez votre réseau, puis réessayez." }));
      if (result.error) setError(result.error);
      else router.push("/projets");
    });

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="team-title"
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(31rem,calc(100vw-2rem))] overflow-y-auto rounded-xl bg-surface p-6 text-left text-ink shadow-float backdrop:bg-ink/40"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id="team-title" className="font-display text-lg font-semibold">{owns ? "Partager ce projet" : "Participants"}</h2>
        <button type="button" aria-label="Fermer" onClick={onClose} className="-mt-1.5 -mr-2 grid size-9 place-items-center rounded-lg text-ink-soft transition-colors hover:bg-canvas">
          <X className="size-[18px]" aria-hidden />
        </button>
      </div>

      <ul aria-label="Participants" className="mt-4 space-y-3.5">
        {people.map((person) => (
          <PersonRow
            key={person.id}
            person={person}
            isMe={person.id === team.me}
            place={present.find((p) => p.id === person.id)?.place ?? null}
            action={
              !owns || person.role === "owner" ? null : leaving === person.id ? (
                <Confirm label="Oui, retirer" disabled={pending} onConfirm={() => run(() => removePerson(projectId, person.id))} onCancel={() => setLeaving(null)} />
              ) : (
                <RowButton label={`Retirer ${person.name}`} disabled={pending} onClick={() => setLeaving(person.id)}>Retirer</RowButton>
              )
            }
          />
        ))}
        {team.invitations.map(({ id, guest, expiresAt }) => (
          <li key={id} className="flex items-center gap-3">
            <Avatar name={guest} pending className="size-9 text-xs" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{guest}</p>
              <p className="text-[13px] text-ink-muted">Invitation en attente, valable jusqu&apos;au {formatDate(expiresAt)}</p>
            </div>
            <RowButton label={`Annuler l'invitation de ${guest}`} disabled={pending} onClick={() => run(() => cancelInvitation(projectId, id), () => setCreated(null))}>
              Annuler
            </RowButton>
          </li>
        ))}
      </ul>

      {error && <Notice tone="error" className="mt-4">{error}</Notice>}

      {owns ? (
        <div className="mt-5 border-t border-line pt-5">
          {created ? (
            <NewLink {...created} onDone={() => setCreated(null)} />
          ) : (
            <InviteForm
              asksMyName={team.myName === null}
              pending={pending}
              onInvite={(guest, myName) =>
                run(
                  () => inviteGuest(projectId, guest, myName),
                  ({ token }) => token && setCreated({ guest, address: `${window.location.origin}/invitation/${token}` }),
                )
              }
            />
          )}
        </div>
      ) : (
        <div className="mt-5 flex items-center justify-between gap-4 border-t border-line pt-4">
          <p className="text-[13px] text-ink-soft">{leaving === team.me ? "Quitter ce projet ? Ce que vous avez enregistré y reste." : "Vos échanges avec l'assistant ne sont visibles que par vous."}</p>
          {leaving === team.me ? (
            <Confirm label="Oui, quitter" disabled={pending} onConfirm={leave} onCancel={() => setLeaving(null)} />
          ) : (
            <RowButton disabled={pending} onClick={() => setLeaving(team.me)}>Quitter le projet</RowButton>
          )}
        </div>
      )}
    </dialog>
  );
}

function PersonRow({ person, isMe, place, action }: { person: Person; isMe: boolean; place: string | null; action: ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <Avatar name={person.name} className="size-9 text-xs" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">
          {person.name}
          {isMe && <span className="font-normal text-ink-muted"> (vous)</span>}
        </p>
        <p className="truncate text-[13px] text-ink-muted" title={person.email ?? undefined}>
          {place ? <span className="font-medium text-good">En ce moment : {place}</span> : ROLES[person.role!]}
          {person.email && !isMe && ` · ${person.email}`}
        </p>
      </div>
      {action}
    </li>
  );
}

function RowButton({ label, children, disabled, onClick }: { label?: string; children: ReactNode; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="h-9 shrink-0 rounded-lg px-2.5 text-[13px] font-semibold text-ink-soft transition-colors hover:bg-canvas hover:text-ink disabled:opacity-50">
      {children}
    </button>
  );
}

function Confirm({ label, disabled, onConfirm, onCancel }: { label: string; disabled: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      <RowButton disabled={disabled} onClick={onCancel}>Non</RowButton>
      <Button variant="danger" className="h-9 px-3 text-[13px]" disabled={disabled} onClick={onConfirm}>{label}</Button>
    </div>
  );
}

function InviteForm({ asksMyName, pending, onInvite }: { asksMyName: boolean; pending: boolean; onInvite: (guest: string, myName: string | null) => void }) {
  const [guest, setGuest] = useState("");
  const [myName, setMyName] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onInvite(guest.trim(), asksMyName ? myName.trim() : null);
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      {asksMyName && (
        <Field id="team-me" label="Votre nom" hint="Les personnes invitées le verront.">
          {(props) => <TextInput {...props} value={myName} onChange={(event) => setMyName(event.target.value)} autoComplete="name" required maxLength={80} />}
        </Field>
      )}
      <Field id="team-guest" label="Personne à inviter">
        {(props) => <TextInput {...props} value={guest} onChange={(event) => setGuest(event.target.value)} placeholder="Prénom et nom" autoComplete="off" required maxLength={80} />}
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-64 text-[13px] text-ink-soft">Elle pourra tout modifier dans ce projet, et ne verra aucun de vos autres projets.</p>
        <Button type="submit" disabled={pending}>{pending ? "Un instant…" : "Créer son lien"}</Button>
      </div>
    </form>
  );
}

/** Le lien à envoyer. L'application n'envoie rien elle-même. */
function NewLink({ guest, address, onDone }: { guest: string; address: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const copy = async () => {
    input.current?.select();
    // Certains navigateurs refusent d'écrire dans le presse-papiers : l'adresse reste sélectionnée, prête à copier.
    await navigator.clipboard.writeText(address).then(() => setCopied(true), () => setCopied(false));
  };
  return (
    <div>
      <label htmlFor="team-link" className="block text-sm font-semibold">Le lien de {guest} est prêt</label>
      <p className="mt-1 text-[13px] text-ink-soft">
        Envoyez-le par e-mail ou par message. Il sert une seule fois, pendant {INVITATION_DAYS} jours, et ne sera plus affiché ensuite.
      </p>
      <div className="mt-3 flex gap-2">
        <input
          id="team-link"
          ref={input}
          readOnly
          value={address}
          onFocus={(event) => event.target.select()}
          className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-canvas px-3 text-sm text-ink-soft"
        />
        <Button onClick={() => void copy()}>
          {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
          {copied ? "Copié" : "Copier"}
        </Button>
      </div>
      <button type="button" onClick={onDone} className="mt-3 text-[13px] font-semibold text-navy underline-offset-4 hover:underline">
        Inviter une autre personne
      </button>
    </div>
  );
}
