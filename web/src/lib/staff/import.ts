import "server-only";
import { readSheet } from "read-excel-file/node";

// Reading the engagements file that staff upload (.xlsx or .csv) into plain
// rows for access.staff_import_engagements (migration 19). This file only maps
// columns and turns every cell into text. All the checks run in the database,
// so the preview and the real import always agree.

// Server actions accept up to 1MB by default (next.config serverActions.bodySizeLimit).
export const MAX_FILE_BYTES = 900 * 1024;
export const MAX_ROWS = 2000;

export type ImportField =
  | "supplier_number"
  | "supplier_name"
  | "contact_name"
  | "contact_phone"
  | "kindergarten_code"
  | "kindergarten_name"
  | "teacher_name"
  | "teacher_phone"
  | "domain"
  | "engagement_type"
  | "tariff"
  | "max_sessions"
  | "annual_budget";

/** The template's columns, in order. The first name of each is the one in the template. */
export const COLUMNS: { field: ImportField; names: string[]; required: boolean }[] = [
  { field: "supplier_number", names: ["מספר ספק"], required: true },
  { field: "supplier_name", names: ["שם ספק", "ספק", "שם המפעיל"], required: true },
  { field: "contact_name", names: ["שם איש קשר", "איש קשר"], required: false },
  { field: "contact_phone", names: ["נייד איש קשר", "טלפון איש קשר"], required: false },
  { field: "kindergarten_code", names: ["סמל גן"], required: true },
  { field: "kindergarten_name", names: ["שם גן", "גן", "שם הגן"], required: true },
  { field: "teacher_name", names: ["שם גננת", "גננת"], required: false },
  { field: "teacher_phone", names: ["נייד גננת", "טלפון גננת"], required: false },
  { field: "domain", names: ["תחום", "תחום פעילות"], required: true },
  { field: "engagement_type", names: ["סוג התקשרות"], required: false },
  { field: "tariff", names: ["תעריף", "עלות למפגש", "תעריף למפגש"], required: true },
  { field: "max_sessions", names: ["תקרת מפגשים", "מספר מפגשים", "מספר מפגשים מקסימלי"], required: true },
  { field: "annual_budget", names: ["תקרה כספית", "סכום שנתי"], required: false },
];

export type ImportRow = { line: number } & Partial<Record<ImportField, string>>;

export type ParsedFile = { ok: true; rows: ImportRow[] } | { ok: false; message: string };

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return "";
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  }
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (v instanceof Date) return "";
  return String(v).replace(/\s+/g, " ").trim();
}

const normHeader = (h: string) => h.replace(/[\s"'״׳()]/g, "");

/** A small CSV reader: quotes, "" inside quotes, CRLF or LF, and a BOM. Comma or semicolon. */
function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  rows.push(row);
  return rows;
}

export async function parseUpload(file: File): Promise<ParsedFile> {
  if (file.size === 0) return { ok: false, message: "הקובץ ריק." };
  if (file.size > MAX_FILE_BYTES) return { ok: false, message: "הקובץ גדול מדי. אפשר להעלות עד 900KB. אפשר למחוק עמודות שלא צריך או לחלק לכמה קבצים." };

  const name = file.name.toLowerCase();
  let grid: string[][];
  try {
    if (name.endsWith(".xlsx")) {
      const data = await readSheet(Buffer.from(await file.arrayBuffer()));
      grid = data.map((r) => r.map(cellText));
    } else if (name.endsWith(".csv")) {
      grid = parseCsv(new TextDecoder("utf-8").decode(await file.arrayBuffer())).map((r) => r.map(cellText));
    } else {
      return { ok: false, message: "אפשר להעלות קובץ אקסל (xlsx) או CSV. קובץ xls או xlsb ישן צריך לשמור קודם כ-xlsx." };
    }
  } catch (err) {
    console.error("[staff] import: reading the file failed:", err instanceof Error ? err.message : "unknown");
    return { ok: false, message: "לא הצלחנו לקרוא את הקובץ. כדאי לשמור אותו שוב באקסל כ-xlsx ולנסות שוב." };
  }

  // The header is the first row (of the first 10) that has "מספר ספק" and "סמל גן".
  const headerIndex = grid.slice(0, 10).findIndex((r) => {
    const h = r.map(normHeader);
    return h.includes(normHeader("מספר ספק")) && h.includes(normHeader("סמל גן"));
  });
  if (headerIndex < 0) {
    return {
      ok: false,
      message: 'לא נמצאה שורת כותרות עם העמודות "מספר ספק" ו"סמל גן". כדאי להתחיל מקובץ הדוגמה.',
    };
  }
  const header = grid[headerIndex].map(normHeader);
  const index = new Map<ImportField, number>();
  for (const col of COLUMNS) {
    const at = header.findIndex((h) => col.names.some((n) => normHeader(n) === h));
    if (at >= 0) index.set(col.field, at);
  }
  const missing = COLUMNS.filter((c) => c.required && !index.has(c.field)).map((c) => c.names[0]);
  if (missing.length) {
    return { ok: false, message: `חסרות עמודות בקובץ: ${missing.join(", ")}. כדאי להתחיל מקובץ הדוגמה.` };
  }

  const rows: ImportRow[] = [];
  for (let i = headerIndex + 1; i < grid.length; i++) {
    const r = grid[i];
    if (!r.some((v) => v)) continue; // empty row
    const row: ImportRow = { line: i + 1 };
    for (const [field, at] of index) {
      const v = r[at] ?? "";
      if (v) row[field] = v.slice(0, 200);
    }
    rows.push(row);
    if (rows.length > MAX_ROWS) {
      return { ok: false, message: `יש בקובץ יותר מ-${MAX_ROWS} שורות. אפשר לחלק אותו לכמה קבצים.` };
    }
  }
  if (rows.length === 0) return { ok: false, message: "לא נמצאו שורות נתונים מתחת לשורת הכותרות." };
  return { ok: true, rows };
}
