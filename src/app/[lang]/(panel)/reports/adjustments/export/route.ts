import { connection } from "next/server";
import { adjustCsv } from "@/server/adjust-csv";
import { employeeFor, getEmployee } from "@/server/session";

/** CSV of the credit adjustments as filtered on screen. Needs an employee session with reports.export; every export is audited. */
export async function GET(request: Request) {
  await connection();
  if (!(await getEmployee())) return new Response("Not found", { status: 404 });
  const viewer = await employeeFor("reports.export");
  if (!viewer) return new Response("Forbidden", { status: 403 });
  return adjustCsv("credit", request, viewer);
}
