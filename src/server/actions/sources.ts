"use server";

import { cleanSource } from "@/domain/signup-sources";
import type { ActionResult } from "@/lib/action";
import { archiveSource, createSource, moveSource, setSourceRequired, updateSource } from "@/server/services/signup-sources";
import { done, gate } from "./gate";

/** The Sign-up sources page (promotions.manage, like the campaign links). */

const isId = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

export async function saveSourceAction(id: unknown, input: unknown): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  const read = cleanSource(input);
  if (!read.ok) {
    const message = read.error === "name" ? g.e.admin.sourceName : g.e.admin.sourceI18n;
    return { ok: false, error: message, fieldErrors: { [read.error]: message } };
  }
  if (id === null) {
    await createSource(read.value, g.viewer.id, Date.now(), g.ip);
    return done(g.e.admin.sourceSaved);
  }
  if (!isId(id)) return { ok: false, error: g.e.admin.memberSourceInvalid };
  const r = await updateSource(id, read.value, g.viewer.id, Date.now(), g.ip);
  return r.ok ? done(g.e.admin.sourceSaved) : { ok: false, error: g.e.admin.memberSourceInvalid };
}

export async function archiveSourceAction(id: unknown, archived: unknown): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id) || typeof archived !== "boolean") return { ok: false, error: g.e.admin.memberSourceInvalid };
  const r = await archiveSource(id, archived, g.viewer.id, Date.now(), g.ip);
  if (!r.ok) return { ok: false, error: g.e.admin.memberSourceInvalid };
  return done(archived ? g.e.admin.sourceArchived : g.e.admin.sourceRestored);
}

export async function moveSourceAction(id: unknown, direction: unknown): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id) || (direction !== "up" && direction !== "down")) return { ok: false, error: g.e.admin.memberSourceInvalid };
  const r = await moveSource(id, direction, g.viewer.id, Date.now(), g.ip);
  return r.ok ? done(g.e.admin.sourceSaved) : { ok: false, error: g.e.admin.memberSourceInvalid };
}

export async function setSourceRequiredAction(required: unknown): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  if (typeof required !== "boolean") return { ok: false, error: g.e.generic.invalid };
  await setSourceRequired(required, g.viewer.id, Date.now(), g.ip);
  return done(required ? g.e.admin.sourceRequiredOn : g.e.admin.sourceRequiredOff);
}
