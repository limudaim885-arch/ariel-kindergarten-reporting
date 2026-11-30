import type { NextRequest } from "next/server";
import { num, xlsxResponse } from "@/lib/excel";
import { getStaffEngagements } from "@/lib/staff/data";
import { staffExportGate } from "@/lib/staff/export-gate";
import { COLUMNS } from "@/lib/staff/import";

// GET /staff/import/template: an empty import file with two example rows
// (fictitious numbers and phones) and a sheet with the allowed domains and types.
export async function GET(request: NextRequest) {
  const blocked = await staffExportGate(request);
  if (blocked) return blocked;

  const data = await getStaffEngagements(null);
  if (!data) return new Response("לא נמצאה שנת לימודים", { status: 404 });
  const [annual, oneTime] = [data.types[0]?.name ?? "", data.types[1]?.name ?? ""];
  const [d1, d2] = [data.domains[0]?.name ?? "", data.domains[1]?.name ?? ""];

  return xlsxResponse(
    [
      {
        name: "התקשרויות",
        header: COLUMNS.map((c) => c.names[0]),
        widths: [11, 24, 16, 14, 9, 20, 16, 14, 16, 22, 9, 12, 12],
        rows: [
          ["900901", "ספק לדוגמה", "שם איש קשר", "050-0000901", "900901", "גן לדוגמה", "שם הגננת", "050-0000902", d1, annual, num(200), num(32), num(6400)],
          ["900902", "ספק לדוגמה ב", "", "", "900901", "גן לדוגמה", "", "", d2, oneTime, num(450), num(1), null],
        ],
      },
      {
        name: "רשימות",
        header: ["תחום", "סוג התקשרות"],
        widths: [22, 28],
        rows: Array.from({ length: Math.max(data.domains.length, data.types.length) }, (_, i) => [
          data.domains[i]?.name ?? "",
          data.types[i]?.name ?? "",
        ]),
      },
    ],
    "תבנית ייבוא התקשרויות.xlsx",
    "import-template.xlsx",
  );
}
