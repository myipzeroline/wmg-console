import "server-only";
import { q, tolerateMissingColumn } from "@/server/db";

/** Whether deposits have the column of what staff typed with one they credited by hand (migration 43); once true, kept. */
let seen = false;

/** Before migration 43 a deposit has no staff note: the lists and reports that show one read none instead of failing. */
export async function staffNotesReady(): Promise<boolean> {
  if (!seen) seen = await tolerateMissingColumn(async () => (await q("SELECT staff_note FROM deposits LIMIT 0"), true), false);
  return seen;
}
