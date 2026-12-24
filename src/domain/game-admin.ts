/** Rules of the back office's game provider page: filtering the list and matching logo files. Pure. */
import { hasBetLimit, type BetLimitKind, type BetLimitSetting } from "./bet-limits";
import { isProductId, type Category } from "./game-products";

export { isProductId };

export interface AdminProduct {
  id: string;
  name: string;
  /** the tab members see it under (staff's choice, else the default) */
  category: Category;
  /** staff's choice of tab; null when the default is used */
  chosen: Category | null;
  /** the tab it falls in without staff's choice */
  byDefault: Category;
  enabled: boolean;
  available: boolean;
  games: number;
  logo: string | null;
  icon: string | null;
  /** how its games take a bet limit (group, amounts), or null when AMB takes none for it */
  betLimitKind: BetLimitKind | null;
  betLimit: BetLimitSetting;
  /** what went wrong when the last sync could not read its games, and when; null once they were read */
  syncError: string | null;
  syncFailedAt: number | null;
}

export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
export const MAX_BULK_FILES = 150;
export const MAX_BULK_PRODUCTS = 500;

export const STATUS_FILTERS = ["on", "off", "nologo", "noicon", "limited", "syncfail", "unavailable"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];
export interface ProductFilter {
  query: string;
  category: Category | "";
  status: StatusFilter | "";
}
export const NO_FILTER: ProductFilter = { query: "", category: "", status: "" };

const HAS_STATUS: Record<StatusFilter, (p: AdminProduct) => boolean> = {
  on: (p) => p.available && p.enabled,
  off: (p) => p.available && !p.enabled,
  nologo: (p) => !p.logo,
  noicon: (p) => !p.icon,
  limited: (p) => hasBetLimit(p.betLimit),
  syncfail: (p) => p.syncError !== null,
  unavailable: (p) => !p.available,
};

export function filterProducts<P extends AdminProduct>(list: readonly P[], f: ProductFilter): P[] {
  const query = f.query.trim().toLowerCase();
  return list.filter(
    (p) =>
      (!query || p.name.toLowerCase().includes(query) || p.id.toLowerCase().includes(query)) &&
      (!f.category || p.category === f.category) &&
      (!f.status || HAS_STATUS[f.status](p)),
  );
}

export type MatchStatus = "new" | "replace" | "unknown" | "duplicate" | "tooBig" | "badType";
export const willSave = (status: MatchStatus) => status === "new" || status === "replace";

export interface LogoFile {
  name: string;
  size: number;
  type: string;
}
export interface LogoMatch<F extends LogoFile = LogoFile> {
  file: F;
  productId: string | null;
  productName: string | null;
  status: MatchStatus;
}

const EXTENSION = /\.(png|jpe?g|webp)$/i;
const MIME = new Set(["", "image/png", "image/jpeg", "image/webp"]);

/** Each file names its provider: "PGSOFT.png" is the logo (or icon) of PGSOFT. */
export function matchLogoFiles<F extends LogoFile>(files: readonly F[], products: readonly AdminProduct[], picture: "logo" | "icon" = "logo"): LogoMatch<F>[] {
  const byId = new Map(products.map((p) => [p.id.toLowerCase(), p]));
  const named = files.map((file) => {
    const image = EXTENSION.test(file.name) && MIME.has(file.type);
    return { file, image, product: image ? byId.get(file.name.replace(EXTENSION, "").toLowerCase()) : undefined };
  });
  const count = new Map<string, number>();
  for (const n of named) if (n.product) count.set(n.product.id, (count.get(n.product.id) ?? 0) + 1);
  return named.map(({ file, image, product }) => ({
    file,
    productId: product?.id ?? null,
    productName: product?.name ?? null,
    status: !image
      ? "badType"
      : file.size > MAX_LOGO_BYTES
        ? "tooBig"
        : !product
          ? "unknown"
          : count.get(product.id)! > 1
            ? "duplicate"
            : product[picture]
              ? "replace"
              : "new",
  }));
}
