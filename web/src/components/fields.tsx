import type { ReactNode } from "react";

// Plain form fields for the staff forms. They render on the server and work
// inside <ActionForm>. Every field has a visible label and an optional hint
// tied to it with aria-describedby.

export const fieldClass =
  "w-full rounded-[10px] border border-field-border bg-surface px-3 py-2 text-base text-ink disabled:opacity-60";

function Hint({ id, children }: { id: string; children?: ReactNode }) {
  return children ? (
    <p id={id} className="mt-1 text-xs text-ink-muted">
      {children}
    </p>
  ) : null;
}

export function TextField({
  id,
  name,
  label,
  defaultValue,
  hint,
  required,
  maxLength = 150,
  type = "text",
  inputMode,
  dir,
  placeholder,
  autoComplete = "off",
  min,
  max,
  step,
}: {
  id: string;
  name: string;
  label: string;
  defaultValue?: string | number | null;
  hint?: ReactNode;
  required?: boolean;
  maxLength?: number;
  type?: "text" | "email" | "tel" | "number" | "date";
  inputMode?: "numeric" | "decimal" | "tel" | "email" | "text";
  dir?: "ltr" | "rtl";
  placeholder?: string;
  autoComplete?: string;
  min?: number | string;
  max?: number | string;
  step?: number | string;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-ink">
        {label}
        {required ? <span className="text-ink-muted"> (חובה)</span> : null}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        inputMode={inputMode}
        dir={dir}
        defaultValue={defaultValue ?? undefined}
        required={required}
        maxLength={type === "number" || type === "date" ? undefined : maxLength}
        placeholder={placeholder}
        autoComplete={autoComplete}
        min={min}
        max={max}
        step={step}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={fieldClass}
      />
      <Hint id={`${id}-hint`}>{hint}</Hint>
    </div>
  );
}

export function SelectField({
  id,
  name,
  label,
  defaultValue,
  options,
  emptyLabel,
  hint,
  required,
}: {
  id: string;
  name: string;
  label: string;
  defaultValue?: string | number | null;
  options: { value: string | number; label: string }[];
  /** Adds a first, empty option ("not chosen"). */
  emptyLabel?: string;
  hint?: ReactNode;
  required?: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-ink">
        {label}
        {required ? <span className="text-ink-muted"> (חובה)</span> : null}
      </label>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue === null || defaultValue === undefined ? "" : String(defaultValue)}
        required={required}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={fieldClass}
      >
        {emptyLabel !== undefined ? <option value="">{emptyLabel}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Hint id={`${id}-hint`}>{hint}</Hint>
    </div>
  );
}

export function CheckField({
  id,
  name,
  label,
  defaultChecked,
  hint,
}: {
  id: string;
  name: string;
  label: string;
  defaultChecked?: boolean;
  hint?: ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-2">
        <input
          id={id}
          name={name}
          type="checkbox"
          defaultChecked={defaultChecked}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="size-5 accent-accent"
        />
        <label htmlFor={id} className="text-base text-ink">
          {label}
        </label>
      </div>
      <Hint id={`${id}-hint`}>{hint}</Hint>
    </div>
  );
}
