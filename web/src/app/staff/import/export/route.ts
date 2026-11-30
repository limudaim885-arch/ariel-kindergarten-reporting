import type { NextRequest } from "next/server";
import { money, num, xlsxResponse } from "@/lib/excel";
import { getStaffEngagements } from "@/lib/staff/data";
import { staffExportGate } from "@/lib/staff/export-gate";
import { COLUMNS } from "@/lib/staff/import";

// GET /staff/import/export?year=2027: the active engagements of one school year,
// in the import file's columns. No phones: they never leave the server.
// Importing this file back changes nothing (every row is "already exists").
export async function GET(request: NextRequest) {
  const blocked = await staffExportGate(request);
  if (blocked) return blocked;

  const yearParam = request.nextUrl.searchParams.get("year");
  const year = yearParam && /^\d{4}$/.test(yearParam) ? Number(yearParam) : null;
  const data = await getStaffEngagements(year);
  if (!data) return new Response("שנת לימודים לא תקינה", { status: 400 });
  const yearName = data.years.find((y) => y.school_year_id === data.school_year_id)?.name ?? String(data.school_year_id);

  return xlsxResponse(
    [
      {
        name: "התקשרויות",
        header: COLUMNS.map((c) => c.names[0]),
        widths: [11, 26, 16, 14, 9, 22, 16, 14, 16, 22, 10, 12, 14],
        rows: data.engagements
          .filter((e) => e.is_active)
          .map((e) => [
            e.supplier.number,
            e.supplier.name,
            "",
            "",
            e.kindergarten.code,
            e.kindergarten.name,
            "",
            "",
            e.domain,
            e.engagement_type,
            money(e.tariff),
            num(e.max_sessions),
            money(e.annual_budget),
          ]),
      },
    ],
    `התקשרויות ${yearName.replace(/"/g, "")}.xlsx`,
    `engagements-${data.school_year_id}.xlsx`,
  );
}
