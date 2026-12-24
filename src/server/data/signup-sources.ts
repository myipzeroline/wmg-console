import "server-only";
import { io } from "next/cache";
import { readSourceI18n, sourceName, type SourceI18n } from "@/domain/signup-sources";
import { q, tolerateMissingTable } from "@/server/db";
import { getSetting } from "@/server/services/settings";
import { requireEmployee } from "@/server/session";

export interface SourceView {
  id: number;
  name: string;
  i18n: SourceI18n;
  active: boolean;
  archivedAt: number | null;
  /** members who named it, ever */
  members: number;
}

type Row = { id: number; name: string; i18n: string | null; active: number; archived_at: number | null; members: number };

/** The Sign-up sources page: the list in members' order (put away ones last), each with its members so far. */
export async function getSignupSources(): Promise<{ sources: SourceView[]; required: boolean; ready: boolean }> {
  await requireEmployee("promotions.manage");
  await io();
  const rows = await tolerateMissingTable(
    () =>
      q<Row>(
        `SELECT s.id, s.name, s.i18n, s.active, s.archived_at,
                (SELECT COUNT(*) FROM users u WHERE u.signup_source_id = s.id AND u.role = 'member' AND u.is_simulated = 0) AS members
         FROM signup_sources s ORDER BY (s.archived_at IS NOT NULL), s.sort, s.id`,
      ),
    null,
  );
  const site = await getSetting("site");
  if (rows === null) return { sources: [], required: site.sourceRequired, ready: false };
  return {
    sources: rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      i18n: readSourceI18n(r.i18n),
      active: !!r.active,
      archivedAt: r.archived_at === null ? null : Number(r.archived_at),
      members: Number(r.members),
    })),
    required: site.sourceRequired,
    ready: true,
  };
}

/** The sources staff can pick (signing a customer up, the member list's filter), named in `lang`. */
export async function sourceOptions(lang: string, { withHidden = false } = {}): Promise<{ id: number; name: string; active: boolean }[]> {
  const rows = await tolerateMissingTable(
    () => q<Omit<Row, "members">>(`SELECT id, name, i18n, active, archived_at FROM signup_sources WHERE archived_at IS NULL ${withHidden ? "" : "AND active = 1"} ORDER BY sort, id`),
    [],
  );
  return rows.map((r) => ({ id: Number(r.id), name: sourceName({ name: r.name, i18n: readSourceI18n(r.i18n) }, lang), active: !!r.active }));
}
