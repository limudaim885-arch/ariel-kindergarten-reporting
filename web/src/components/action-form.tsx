"use client";

import { useState, useTransition, type ReactNode } from "react";
import { buttonClass } from "@/components/ui";
import type { FormResult } from "@/lib/staff/types";

/**
 * A form that posts its fields to a server action and shows the message the
 * action returns. On success the action redirects, so there is nothing to show.
 * The submit is handled here (not with <form action>) so a failed save keeps
 * everything the user typed.
 */
export function ActionForm({
  action,
  submitLabel,
  pendingLabel = "שומר…",
  children,
  className = "space-y-4",
  label,
}: {
  action: (formData: FormData) => Promise<FormResult>;
  submitLabel: string;
  pendingLabel?: string;
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      aria-label={label}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        setMessage(null);
        startTransition(async () => {
          const result = await action(formData);
          if (result?.message) setMessage(result.message);
        });
      }}
    >
      {message ? (
        <p role="alert" className="rounded-lg bg-critical-soft px-3 py-2 text-sm font-medium text-critical">
          {message}
        </p>
      ) : null}
      {children}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? pendingLabel : submitLabel}
      </button>
    </form>
  );
}
