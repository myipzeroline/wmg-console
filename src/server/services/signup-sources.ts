import "server-only";
import type { SourceInput } from "@/domain/signup-sources";
import { json, q, q1, run, tx } from "@/server/db";
import { refreshMemberSite } from "@/server/member-site";
import { audit, changes } from "./audit";
import { getSetting, setSetting } from "./settings";

/** Staff's list of sign-up sources (Sign-up sources page). Every change is audited and reaches the member site at once. */

type Result = { ok: true; id: number } | { ok: false; error: "notFound" };
type Row = { id: number; name: string; i18n: string | null; active: number; sort: number; archived_at: number | null };

const ROW = "SELECT id, name, i18n, active, sort, archived_at FROM signup_sources WHERE id = ?";
const stored = (r: Row) => ({ name: r.name, i18n: json.parse<Record<string, string>>(r.i18n ?? "", {}), active: !!r.active });

export async function createSource(input: SourceInput, actorId: number, now: number, ip: string | null): Promise<Result> {
  const id = await tx(async () => {
    const last = await q1<{ m: number | null }>("SELECT MAX(sort) AS m FROM signup_sources");
    const made = (
      await run(
        "INSERT INTO signup_sources (name, i18n, sort, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        input.name,
        Object.keys(input.i18n).length ? json.str(input.i18n) : null,
        Number(last?.m ?? 0) + 1,
        input.active ? 1 : 0,
        now,
        now,
      )
    ).lastId;
    await audit(actorId, "source.create", `source:${made}`, input, now, ip);
    return Number(made);
  });
  refreshMemberSite(["settings"]);
  return { ok: true, id };
}

export async function updateSource(id: number, input: SourceInput, actorId: number, now: number, ip: string | null): Promise<Result> {
  const before = await q1<Row>(ROW, id);
  if (!before) return { ok: false, error: "notFound" };
  await run(
    "UPDATE signup_sources SET name = ?, i18n = ?, active = ?, updated_at = ? WHERE id = ?",
    input.name,
    Object.keys(input.i18n).length ? json.str(input.i18n) : null,
    input.active ? 1 : 0,
    now,
    id,
  );
  const diff = changes(stored(before), input);
  if (Object.keys(diff.after).length > 0) await audit(actorId, "source.edit", `source:${id}`, diff, now, ip);
  refreshMemberSite(["settings"]);
  return { ok: true, id };
}

/** Put a source away (members no longer see it; the members who named it keep it) or bring it back. */
export async function archiveSource(id: number, archived: boolean, actorId: number, now: number, ip: string | null): Promise<Result> {
  const before = await q1<Row>(ROW, id);
  if (!before) return { ok: false, error: "notFound" };
  if ((before.archived_at !== null) === archived) return { ok: true, id };
  await run("UPDATE signup_sources SET archived_at = ?, updated_at = ? WHERE id = ?", archived ? now : null, now, id);
  await audit(actorId, archived ? "source.archive" : "source.restore", `source:${id}`, { name: before.name }, now, ip);
  refreshMemberSite(["settings"]);
  return { ok: true, id };
}

/** One place up or down the list members see. */
export async function moveSource(id: number, direction: "up" | "down", actorId: number, now: number, ip: string | null): Promise<Result> {
  const moved = await tx(async () => {
    const list = await q<{ id: number; sort: number }>("SELECT id, sort FROM signup_sources WHERE archived_at IS NULL ORDER BY sort, id FOR UPDATE");
    const at = list.findIndex((s) => Number(s.id) === id);
    if (at < 0) return false;
    const to = direction === "up" ? at - 1 : at + 1;
    if (to < 0 || to >= list.length) return true;
    const order = list.map((s) => Number(s.id));
    [order[at], order[to]] = [order[to], order[at]];
    for (const [i, sid] of order.entries()) await run("UPDATE signup_sources SET sort = ? WHERE id = ?", i + 1, sid);
    await audit(actorId, "source.move", `source:${id}`, { direction }, now, ip);
    return true;
  });
  if (!moved) return { ok: false, error: "notFound" };
  refreshMemberSite(["settings"]);
  return { ok: true, id };
}

/** Whether a member must pick a source to sign up (settings.site.sourceRequired). */
export async function setSourceRequired(required: boolean, actorId: number, now: number, ip: string | null) {
  const site = await getSetting("site");
  if (site.sourceRequired === required) return;
  await setSetting("site", { ...site, sourceRequired: required }, now);
  await audit(actorId, "settings.site", "site", { before: { sourceRequired: site.sourceRequired }, after: { sourceRequired: required } }, now, ip);
  refreshMemberSite(["settings"]);
}
