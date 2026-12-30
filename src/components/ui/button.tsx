import { clsx } from "clsx";
import Link from "next/link";
import type { ComponentProps } from "react";

/** « quiet » : une action secondaire, sans cadre. */
type Variant = "primary" | "secondary" | "quiet" | "danger";

const styles = (variant: Variant) =>
  clsx(
    "inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold whitespace-nowrap transition-colors disabled:opacity-50",
    variant === "primary" && "bg-navy text-white hover:bg-navy-deep",
    variant === "secondary" && "border border-line-strong bg-surface text-ink hover:bg-canvas",
    variant === "quiet" && "text-ink-soft hover:bg-canvas hover:text-ink",
    variant === "danger" && "bg-danger text-white hover:bg-[#8f1d17]",
  );

export function Button({
  variant = "primary",
  className,
  type = "button",
  ...props
}: ComponentProps<"button"> & { variant?: Variant }) {
  return <button type={type} className={clsx(styles(variant), className)} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={clsx(styles(variant), className)} {...props} />;
}
