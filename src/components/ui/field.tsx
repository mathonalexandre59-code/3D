import { clsx } from "clsx";
import type { ComponentProps, ReactNode } from "react";

const control =
  "w-full rounded-lg border bg-surface px-3 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-offset-0";

export const inputClass = (invalid = false) =>
  clsx(control, "h-10", invalid ? "border-danger" : "border-line-strong");

/** Libellé, champ, aide et message d'erreur, reliés pour les lecteurs d'écran. */
export function Field({
  id,
  label,
  hint,
  error,
  optional = false,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  children: (props: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => ReactNode;
}) {
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
        {optional && <span className="font-normal text-ink-muted"> (facultatif)</span>}
      </label>
      {children({ id, "aria-invalid": Boolean(error), "aria-describedby": describedBy || undefined })}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-ink-muted">
          {hint}
        </p>
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="mt-1.5 text-xs font-medium text-danger">
      {children}
    </p>
  );
}

export function TextInput({ className, ...props }: ComponentProps<"input">) {
  return <input className={clsx(inputClass(props["aria-invalid"] === true), className)} {...props} />;
}

export function TextArea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={clsx(
        control,
        "py-2.5 leading-relaxed",
        props["aria-invalid"] ? "border-danger" : "border-line-strong",
        className,
      )}
      {...props}
    />
  );
}
