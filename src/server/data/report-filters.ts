import "server-only";
import { productName } from "@/domain/game-products";
import { REPORT_FILTERS, type FilterChoice, type FilterChoices } from "@/domain/report-filters";
import type { ReportId } from "@/domain/reports";
import { q } from "@/server/db";
import type { ReportsDict } from "./reports";

/** The report's own choices in the order its spec lists them, each with its word. */
const own = (ids: readonly string[] | undefined, words: Record<string, string>): FilterChoice[] | undefined => ids?.map((id) => ({ id, label: words[id] ?? id }));

/** A table not there yet (a newer migration, or the old system never had it): no choices. */
const noTable = (e: unknown): never[] => {
  if ((e as { errno?: number }).errno === 1146) return [];
  throw e;
};

/**
 * Each of a report's filters with its choices and their words: its kinds, events and statuses, and from the
 * database the game providers that have bets, the promotions and the staff. A provider, promotion or staff
 * member not among them filters nothing (withinChoices drops it).
 */
export async function filterChoices(id: ReportId, R: ReportsDict): Promise<FilterChoices> {
  const spec = REPORT_FILTERS[id];
  if (!spec) return {};
  const kindWords: Partial<Record<ReportId, Record<string, string>>> = {
    finance: { deposit: R.finance.deposit, withdraw: R.finance.withdraw, adjust: R.finance.adjust },
    points: R.filter.pointKinds,
    memberedits: R.t.admin.people.member.editKinds,
  };
  const statusWords: Partial<Record<ReportId, Record<string, string>>> = {
    finance: R.finance.status,
    bets: { settled: R.bets.status.SETTLED, open: R.bets.status.OPEN, back: R.filter.betsBack, moves: `${R.bets.kinds.tip} / ${R.bets.kinds.adjust}` },
  };
  const [products, promos, staff] = await Promise.all([
    spec.product
      ? // The providers that have bets (MariaDB reads them from the provider index, not the table), named as the bets report names them.
        q<{ id: string; name: string | null }>(
          "SELECT s.product_id AS id, p.name FROM (SELECT DISTINCT product_id FROM game_txns) s LEFT JOIN game_products p ON p.product_id = s.product_id",
        ).catch(noTable)
      : null,
    spec.promo ? q<{ id: number; title: string }>("SELECT id, title FROM promotions ORDER BY active DESC, title").catch(noTable) : null,
    spec.staff ? q<{ id: number; name: string }>("SELECT id, COALESCE(username, name) AS name FROM employees ORDER BY name") : null,
  ]);
  return {
    kinds: own(spec.kinds, kindWords[id] ?? {}),
    events: own(spec.events, R.signins.events),
    statuses: own(spec.statuses, statusWords[id] ?? {}),
    products: products?.map((p) => ({ id: p.id, label: p.name || productName(p.id) })).sort((a, b) => a.label.localeCompare(b.label)),
    promos: promos?.map((p) => ({ id: String(p.id), label: p.title })),
    staff: staff?.map((s) => ({ id: String(s.id), label: s.name })),
  };
}
