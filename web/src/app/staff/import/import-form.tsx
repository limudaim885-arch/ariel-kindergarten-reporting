"use client";

import Link from "next/link";
import { useId, useRef, useState, useTransition } from "react";
import { fieldClass } from "@/components/fields";
import {
  StatCard,
  buttonClass,
  secondaryButtonClass,
  stackedBody,
  stackedCell,
  stackedHead,
  stackedRow,
  stackedTable,
} from "@/components/ui";
import { formatMoney } from "@/lib/format";
import type { ImportLine, ImportResult } from "./actions";
import { runImport } from "./actions";

const MAX_BYTES = 900 * 1024;
// Same order as COLUMNS in lib/staff/import.ts (kept here so the browser bundle stays small).
const RAW_HEADER = [
  "מספר ספק", "שם ספק", "שם איש קשר", "נייד איש קשר", "סמל גן", "שם גן",
  "שם גננת", "נייד גננת", "תחום", "סוג התקשרות", "תעריף", "תקרת מפגשים", "תקרה כספית",
];

/** CSV cell for Excel. A value that starts with = + - @ is kept as text, never a formula. */
function csvCell(value: string | number): string {
  let v = String(value);
  if (/^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v)) v = `'${v}`;
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function rejectedCsvHref(rows: ImportLine[]): string {
  const lines = [["שורה בקובץ", "סיבת הדחייה", ...RAW_HEADER]].concat(
    rows.filter((r) => r.status === "bad").map((r) => [String(r.line), r.reason ?? "", ...(r.raw ?? [])]),
  );
  const text = "﻿" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n");
  return `data:text/csv;charset=utf-8,${encodeURIComponent(text)}`;
}

const GROUPS: { status: ImportLine["status"]; title: string; empty: string }[] = [
  { status: "bad", title: "נדחו", empty: "אין שורות שנדחו." },
  { status: "warn", title: "ייכנסו עם הערה", empty: "אין שורות עם הערה." },
  { status: "ok", title: "תקינות", empty: "אין שורות תקינות." },
  { status: "skip", title: "כבר קיימות, לא ישתנו", empty: "אין שורות קיימות." },
];

function ResultTable({ rows, bad }: { rows: ImportLine[]; bad: boolean }) {
  const shown = rows.slice(0, 200);
  return (
    <>
      <table className={stackedTable}>
        <thead className={stackedHead}>
          <tr className="border-b border-line text-sm text-ink-muted">
            <th className="px-3 py-2 font-medium">שורה</th>
            <th className="px-3 py-2 font-medium">ספק</th>
            <th className="px-3 py-2 font-medium">גן</th>
            <th className="px-3 py-2 font-medium">תחום ותעריף</th>
            <th className="px-3 py-2 font-medium">{bad ? "סיבת הדחייה" : "הערות"}</th>
          </tr>
        </thead>
        <tbody className={stackedBody}>
          {shown.map((r) => (
            <tr key={r.line} className={stackedRow}>
              <td className={`${stackedCell} tabular-nums`} data-label="שורה">
                {r.line}
              </td>
              <td className={stackedCell} data-label="ספק">
                {r.supplier || "חסר"}
              </td>
              <td className={stackedCell} data-label="גן">
                {r.kindergarten || "חסר"}
              </td>
              <td className={stackedCell} data-label="תחום ותעריף">
                {[r.domain, r.tariff !== null && r.tariff > 0 ? formatMoney(r.tariff) : null].filter(Boolean).join(" · ") || "חסר"}
              </td>
              <td className={stackedCell} data-label={bad ? "סיבת הדחייה" : "הערות"}>
                {bad ? r.reason : r.notes.join(" · ") || "אין"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > shown.length ? (
        <p className="mt-2 text-sm text-ink-muted">מוצגות 200 השורות הראשונות מתוך {rows.length}.</p>
      ) : null}
    </>
  );
}

export function ImportForm({
  years,
  currentYear,
}: {
  years: { school_year_id: number; name: string; is_current: boolean }[];
  currentYear: number;
}) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function send(mode: "check" | "apply") {
    const form = formRef.current;
    if (!form) return;
    const fd = new FormData(form);
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) {
      setMessage("יש לבחור קובץ.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setMessage("הקובץ גדול מדי. אפשר להעלות עד 900KB.");
      return;
    }
    fd.set("mode", mode);
    setMessage(null);
    startTransition(async () => {
      const r = await runImport(fd);
      if (!r.ok) {
        setMessage(r.message);
        if (mode === "apply") setResult(null);
      } else setResult(r);
    });
  }

  const ok = result?.ok ? result : null;
  const toImport = ok ? ok.counts.ok + ok.counts.warn : 0;

  return (
    <div>
      <form
        ref={formRef}
        className="space-y-4"
        aria-label="ייבוא התקשרויות"
        onSubmit={(e) => {
          e.preventDefault();
          send("check");
        }}
        onChange={() => {
          // A new file or year needs a new check before importing.
          if (ok && !ok.applied) setResult(null);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-file`} className="mb-1 block text-sm font-medium text-ink">
              קובץ (xlsx או CSV)
            </label>
            <input
              id={`${id}-file`}
              name="file"
              type="file"
              required
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className={fieldClass}
            />
          </div>
          <div>
            <label htmlFor={`${id}-year`} className="mb-1 block text-sm font-medium text-ink">
              שנת לימודים
            </label>
            <select id={`${id}-year`} name="year" defaultValue={String(currentYear)} className={fieldClass}>
              {years.map((y) => (
                <option key={y.school_year_id} value={y.school_year_id}>
                  {y.name}
                  {y.is_current ? " (השנה)" : ""}
                </option>
              ))}
            </select>
          </div>
        </div>
        {message ? (
          <p role="alert" className="rounded-lg bg-critical-soft px-3 py-2 text-sm font-medium text-critical">
            {message}
          </p>
        ) : null}
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "בודק…" : "בדיקת הקובץ"}
        </button>
        <p className="text-sm text-ink-muted">הבדיקה לא שומרת כלום. אחריה רואים מה ייכנס, ורק אז מאשרים.</p>
      </form>

      {ok ? (
        <section aria-live="polite" className="mt-6 border-t border-line pt-5">
          <h3 className="mb-3 text-lg font-semibold text-ink">
            {ok.applied ? `הייבוא הושלם: ${ok.fileName}` : `תוצאות הבדיקה: ${ok.fileName}`}
          </h3>
          <div className="mb-4 grid gap-3 sm:grid-cols-4">
            <StatCard title={ok.applied ? "נכנסו" : "תקינות"} value={ok.counts.ok} accent />
            <StatCard title="עם הערה" value={ok.counts.warn} />
            <StatCard title="כבר קיימות" value={ok.counts.skip} />
            <StatCard title="נדחו" value={ok.counts.bad} />
          </div>

          {ok.applied ? (
            <div role="status" className="mb-4 rounded-xl bg-success-soft px-4 py-3 text-success">
              <p>
                <strong>נשמרו {toImport} התקשרויות.</strong> לגננות ולאנשי קשר חדשים צריך לפתוח גישה במסך{" "}
                <Link href="/staff/directory" className="underline">
                  ספקים וגנים
                </Link>
                . התקשרויות שממתינות לאישור מפקחת מופיעות במסך{" "}
                <Link href="/staff/engagements?pending=1" className="underline">
                  ההתקשרויות
                </Link>
                .
              </p>
            </div>
          ) : (
            <div className="mb-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pending || toImport === 0}
                className={buttonClass}
                onClick={() => send("apply")}
              >
                {pending ? "מייבא…" : toImport === 0 ? "אין שורות לייבוא" : `ייבוא ${toImport} שורות`}
              </button>
              <button type="button" disabled={pending} className={secondaryButtonClass} onClick={() => setResult(null)}>
                ביטול
              </button>
            </div>
          )}

          {ok.counts.bad > 0 ? (
            <p className="mb-4">
              <a
                href={rejectedCsvHref(ok.rows)}
                download={`שורות שנדחו - ${ok.fileName.replace(/\.(xlsx|csv)$/i, "")}.csv`}
                className={secondaryButtonClass}
              >
                הורדת השורות שנדחו לתיקון
              </a>
            </p>
          ) : null}

          {GROUPS.map((g) => {
            const rows = ok.rows.filter((r) => r.status === g.status);
            if (rows.length === 0) return null;
            return (
              <details key={g.status} open={g.status !== "skip" && g.status !== "ok"} className="mb-4">
                <summary className="cursor-pointer text-base font-semibold text-ink">
                  {g.title} ({rows.length})
                </summary>
                <div className="mt-2">
                  <ResultTable rows={rows} bad={g.status === "bad"} />
                </div>
              </details>
            );
          })}
        </section>
      ) : null}
    </div>
  );
}
