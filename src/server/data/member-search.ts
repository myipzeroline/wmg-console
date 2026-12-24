import "server-only";
import { referrerSearch } from "@/domain/member-create";
import { ambUsername } from "@/domain/game-products";
import { ambPrefix } from "@/server/amb";
import { contactView } from "@/server/contact-view";
import { q, q1 } from "@/server/db";
import type { Employee } from "@/server/services/employee-auth";

/** A member staff may pick as a referrer: enough to tell people apart (the phone as this viewer may see it). */
export interface ReferrerOption {
  id: number;
  name: string;
  phone: string | null;
  refCode: string;
  gameUser: string;
  status: string;
  /** members this one has referred directly */
  friends: number;
}

type Row = { id: number; name: string; phone: string | null; ref_code: string; status: string; friends: number };

const literal = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const option = (viewer: Employee) => {
  const view = contactView(viewer);
  return (r: Row): ReferrerOption => ({
    id: Number(r.id),
    name: r.name,
    phone: view.phone(r.phone),
    refCode: r.ref_code,
    gameUser: ambUsername(ambPrefix(), Number(r.id)),
    status: r.status,
    friends: Number(r.friends),
  });
};

const SELECT = `SELECT u.id, u.name, u.phone, u.ref_code, u.status,
  (SELECT COUNT(*) FROM users f WHERE f.upline1_id = u.id AND f.is_simulated = 0) AS friends
  FROM users u WHERE u.role = 'member' AND u.is_simulated = 0`;

/**
 * Members matching what a customer said about who referred them: the phone (whole or part), the member number,
 * the game username, the invite code, or part of the name (the member's or their bank account's). The whole phone
 * number and exact codes first; at most eight.
 */
export async function findReferrers(viewer: Employee, typed: string): Promise<ReferrerOption[]> {
  const s = referrerSearch(typed, ambPrefix());
  if (!s) return [];
  const parts: string[] = [];
  const params: (string | number)[] = [];
  const or = (sql: string, ...values: (string | number)[]) => {
    parts.push(sql);
    params.push(...values);
  };
  if (s.phone) or("u.phone = ?", s.phone);
  if (s.phoneDigits) or("u.phone LIKE ?", `%${s.phoneDigits}%`);
  if (s.id) or("u.id = ?", s.id);
  if (s.code) or("u.ref_code = ?", s.code);
  if (s.name) or("u.name LIKE ? OR u.bank_name LIKE ?", `%${literal(s.name)}%`, `%${literal(s.name)}%`);
  // What matches exactly (the whole phone, the code, the number) comes first.
  const exact = [s.phone ? "u.phone = ?" : null, s.code ? "u.ref_code = ?" : null, s.id ? "u.id = ?" : null].filter(Boolean).join(" OR ");
  const exactParams = [s.phone, s.code, s.id].filter((v): v is string | number => v !== undefined);
  const rows = await q<Row>(
    `${SELECT} AND (${parts.join(" OR ")}) ORDER BY ${exact ? `(${exact}) DESC, ` : ""}(u.status = 'active') DESC, u.id DESC LIMIT 8`,
    ...params,
    ...exactParams,
  );
  return rows.map(option(viewer));
}

/** One member as a referrer option (the member list's filter shows who it is). */
export async function referrerById(viewer: Employee, id: number): Promise<ReferrerOption | null> {
  const row = await q1<Row>(`${SELECT} AND u.id = ?`, id);
  return row ? option(viewer)(row) : null;
}
