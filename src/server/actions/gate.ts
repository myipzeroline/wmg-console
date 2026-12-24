import "server-only";
import { refresh } from "next/cache";
import type { Permission } from "@/domain/permissions";
import type { Dict } from "@/i18n/dictionaries";
import { fmt } from "@/i18n/format";
import { serverI18n } from "@/i18n/server";
import type { ActionResult } from "@/lib/action";
import { clientInfo } from "@/server/request";
import { audit } from "@/server/services/audit";
import type { Employee } from "@/server/services/employee-auth";
import { limitLocal } from "@/server/services/ratelimit";
import { employeeFor, getEmployee, needsTotpSetup } from "@/server/session";

/** The shared start and end of every back-office action (server/actions/*.ts). */

/** A success: the page the employee is on is read again, and the message shows. */
export const done = (message: string): ActionResult => {
  refresh();
  return { ok: true, message };
};

/** The employee when they hold `need` and are not flooding the server; otherwise a refusal. `e` is the messages in the request's language. */
export async function gate(need: Permission): Promise<{ viewer: Employee; ip: string | null; e: Dict["errors"] } | { refusal: { ok: false; error: string } }> {
  const [viewer, { t }] = await Promise.all([employeeFor(need), serverI18n()]);
  const e = t.errors;
  if (!viewer) {
    const employee = await getEmployee();
    // Employees who must first set up 2-step sign-in are told so, not that they lack the permission.
    if (employee && !employee.mustChangePassword && (await needsTotpSetup(employee))) return { refusal: { ok: false, error: e.admin.totpRequired } };
    // A signed-in employee trying something they may not do is worth a line in the audit log.
    // Capped per person, so hammering a forbidden action cannot flood the log.
    if (employee && limitLocal(`denied:${employee.id}`, 20, 60_000).ok) await audit(employee.id, "denied", `perm:${need}`).catch(() => {});
    return { refusal: { ok: false, error: fmt(e.generic.denied, { perm: t.admin.shell.perms[need] ?? need }) } };
  }
  if (!limitLocal(`staff:${viewer.id}`, 120, 60_000).ok) return { refusal: { ok: false, error: e.generic.tooFast } };
  return { viewer, ip: (await clientInfo()).ip, e };
}
