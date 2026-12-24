/**
 * Game products from the aggregator (AMB SuperAPI, seamless products) as the member site's lobby shows
 * them: seven category tabs, each product's name and tab, the order products start in, the search key
 * games are found by, and members' game usernames. The aggregator decides which products an agent may
 * use; this list only names and files them. Pure.
 *
 * A copy of the member site's src/lib/game-products.ts (../genz-app): change both together.
 */

/** The tabs, in the order members see them: สล็อต คาสิโน กีฬา หวย การ์ด โป๊กเกอร์ ยิงปลา. */
export const CATEGORIES = ["slot", "casino", "sport", "lotto", "card", "poker", "fishing"] as const;
export type Category = (typeof CATEGORIES)[number];
export const isCategory = (v: unknown): v is Category => (CATEGORIES as readonly unknown[]).includes(v);

export const isProductId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_]{1,40}$/.test(v);

const PRODUCTS: Record<string, [name: string, category: Category]> = {
  "1UP_SPIN": ["1Up Spin", "slot"],
  "5G_GAMES": ["5G Games", "slot"],
  "759GAMING": ["759 Gaming", "slot"],
  "918KISS": ["918Kiss", "slot"],
  ACE333: ["Ace333", "slot"],
  ADVANT: ["Advant Play", "slot"],
  AFB1188_SLOT: ["AFB1188 Slot", "slot"],
  AMBGAMING: ["SpinGo", "slot"],
  AMEBA: ["Ameba", "slot"],
  ASKMEBET: ["Askmebet", "slot"],
  ASKMESLOT: ["Askmeslot", "slot"],
  BIGPOT: ["Bigpot", "slot"],
  BIGTIME: ["BigTime Gaming", "slot"],
  BOOMING: ["Booming", "slot"],
  BOOONGO: ["Booongo", "slot"],
  CG: ["Creative Gaming", "slot"],
  CLOTPLAY: ["ClotPlay", "slot"],
  CQ9: ["CQ9", "slot"],
  DRAGONGAMING: ["Dragon Gaming", "slot"],
  EAZYGAMING: ["Eazy Gaming", "slot"],
  ENDORPHINA: ["Endorphina", "slot"],
  EVOPLAY: ["Evoplay", "slot"],
  EXPANSE: ["Expanse", "slot"],
  FACHAI: ["Fachai", "slot"],
  FUNKY: ["Funky Games", "slot"],
  FUNTA: ["Funta", "slot"],
  GOLDY: ["Goldy", "slot"],
  HABANERO: ["Habanero", "slot"],
  HACKSAW: ["Hacksaw", "slot"],
  HECTICPLAY: ["Hectic Play", "slot"],
  HOTDOG: ["Hotdog", "slot"],
  I8: ["I8", "slot"],
  JILI: ["Jili", "slot"],
  JIMI: ["Jimi Gaming", "slot"],
  JOKER: ["Joker123", "slot"],
  KAGAME: ["KA Gaming", "slot"],
  LIVE22: ["Live22", "slot"],
  MANCALA: ["Mancala Gaming", "slot"],
  MANNA: ["Mannaplay", "slot"],
  MICRO: ["Micro Gaming", "slot"],
  MIMI: ["Mimi Gaming", "slot"],
  NETENT: ["NetEnt", "slot"],
  NEXTSPIN: ["Nextspin", "slot"],
  NINESGAME: ["Nines Game", "slot"],
  NINJA: ["Ninja Slot", "slot"],
  NOLIMIT: ["Nolimit City", "slot"],
  OCTOPLAY: ["Penguin King", "slot"],
  PETERNSONS: ["Peter & Sons", "slot"],
  PGSOFT: ["PG Soft", "slot"],
  PRAGMATICPLAY_SLOT: ["Pragmatic Play Slot", "slot"],
  PRAGMATIC_SLOT: ["Pragmatic Play Slot Global", "slot"],
  REDTIGER: ["Red Tiger", "slot"],
  RELAX: ["Relax Gaming", "slot"],
  RICH88: ["Rich88", "slot"],
  ROYAL: ["Royal Slot Gaming", "slot"],
  SEXY_SLOT: ["Sexy Slot", "slot"],
  SIMPLEPLAY: ["Simple Play", "slot"],
  SLOTOPIA: ["Slotopia", "slot"],
  SLOTXO: ["Slotxo", "slot"],
  SPADE: ["Spade Gaming", "slot"],
  SUNNI: ["Sunni Games", "slot"],
  WAZDAN: ["Wazdan", "slot"],
  WMSLOT: ["WMSlot", "slot"],
  YGGDRASIL: ["Yggdrasil Gaming", "slot"],
  YGR: ["Ygr", "slot"],
  AFB1188_LIVECASINO: ["AFB1188 Livecasino", "casino"],
  AGGAME: ["Choice", "casino"],
  ALLBET: ["AllBet", "casino"],
  BETGAME: ["BetgamesTV", "casino"],
  BIGGAME: ["Big Gaming", "casino"],
  CQ9_LIVECASINO: ["Motivation Gaming", "casino"],
  DREAM: ["Dream Gaming", "casino"],
  EVOLUTION: ["Evolution", "casino"],
  MICRO_LIVECASINO: ["Micro Gaming LiveCasino", "casino"],
  OFALIVE: ["MT Live", "casino"],
  ONCASINO: ["ONLive", "casino"],
  ONEPOWER: ["One Power", "casino"],
  PRAGMATIC_LIVECASINO: ["Pragmatic Play LiveCasino", "casino"],
  PRETTY: ["Pretty Gaming", "casino"],
  SAGAME: ["SA Gaming", "casino"],
  SEXY: ["Sexy Gaming", "casino"],
  VIVO: ["Vivo Gaming", "casino"],
  WECASINO: ["WE Casino", "casino"],
  WINFINITY: ["Winfinity", "casino"],
  WM: ["WM Casino", "casino"],
  YEEBET: ["Yeebet", "casino"],
  AFB1188: ["AFB1188", "sport"],
  AMBSPORTBOOK: ["AmbSportbook", "sport"],
  AOG: ["AOG", "sport"],
  COCKFIGHT: ["Cockfight", "sport"],
  DBSPORT: ["DB Sport", "sport"],
  FB_SPORT: ["FB Sport", "sport"],
  GA28: ["GA28", "sport"],
  LALIKA: ["Lalika", "sport"],
  MUAYPAKYOK: ["Muaypakyok", "sport"],
  SABASPORTS: ["Saba Sport", "sport"],
  SBO: ["Sbobet", "sport"],
  TFGAME: ["TF Gaming", "sport"],
  UFABET: ["Ufabet+", "sport"],
  UMBET: ["Umbet", "sport"],
  KENO: ["Keno", "lotto"],
  KINGMAKER: ["King Midas", "card"],
  AMBPOKER: ["Ambpoker", "poker"],
  KINGPOKER: ["KingPoker", "poker"],
  // Named only: their tab follows their games' type.
  KSGAME: ["KS Game", "slot"],
  MIKIWORLD: ["Miki Worlds", "slot"],
  MINILUCK: ["Miniluck", "slot"],
};
/** Products whose games' type decides the tab (the name above is only a fallback). */
const BY_GAMES = new Set(["KSGAME", "MIKIWORLD", "MINILUCK"]);

/** The tab a game type belongs in ("SLOT", "LIVECASINO", "FISHING" ...); null when it says nothing. */
export function categoryOfType(gameType?: string | null): Category | null {
  const type = (gameType ?? "").toUpperCase();
  if (!type) return null;
  if (type.includes("FISH")) return "fishing";
  if (type.includes("SLOT") || type === "EGAMES") return "slot";
  if (type.includes("CASINO") || type.startsWith("LIVE")) return "casino";
  if (type.includes("SPORT")) return "sport";
  if (type.includes("POKER")) return "poker";
  if (type.includes("LOTT") || type.includes("KENO")) return "lotto";
  if (type.includes("CARD") || type.includes("TABLE") || type.includes("BOARD")) return "card";
  return null;
}

/** The tab a product shows in by default: the list above, else its games' type, else slots. */
export function defaultCategory(productId: string, gameType?: string | null): Category {
  const known = PRODUCTS[productId];
  if (known && !BY_GAMES.has(productId)) return known[1];
  return categoryOfType(gameType) ?? known?.[1] ?? "slot";
}

/** The tab a product shows in: staff's choice when it is one, else the default stored at sync (`grp`). */
export function categoryOf(p: { category: string | null; grp: string | null; productId: string }): Category {
  if (isCategory(p.category)) return p.category;
  if (isCategory(p.grp)) return p.grp;
  return defaultCategory(p.productId);
}

export const productName = (productId: string) => PRODUCTS[productId]?.[0] ?? productId;

/** The providers members know best come first in their tab; the rest by name (staff can turn any off). */
const FEATURED = [
  "PGSOFT",
  "PRAGMATIC_SLOT",
  "PRAGMATICPLAY_SLOT",
  "JILI",
  "JOKER",
  "SLOTXO",
  "FACHAI",
  "CQ9",
  "SPADE",
  "HABANERO",
  "NEXTSPIN",
  "ASKMESLOT",
  "SAGAME",
  "SEXY",
  "EVOLUTION",
  "DREAM",
  "PRETTY",
  "WM",
  "ALLBET",
  "PRAGMATIC_LIVECASINO",
  "BIGGAME",
  "SBO",
  "UFABET",
  "SABASPORTS",
  "AMBSPORTBOOK",
  "AFB1188",
  "KINGMAKER",
  "AMBPOKER",
  "KINGPOKER",
  "KENO",
];
/** The order a product starts in (lower first) when it is first listed. */
export const defaultSort = (productId: string) => {
  const at = FEATURED.indexOf(productId);
  return at === -1 ? 1000 : (at + 1) * 10;
};

/** Lower-case letters (Thai with its vowel and tone marks) and digits only: "Sugar Rush X™" → "sugarrushx". */
export const searchKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

/** Members play under "<prefix><6-digit id>": stable, carries no personal data, and maps back. */
export const ambUsername = (prefix: string, userId: number) => `${prefix}${String(userId).padStart(6, "0")}`;

/** The member a game username belongs to; only the exact form ambUsername makes counts ("gz0000001" is nobody). */
export function userIdOf(prefix: string, username: unknown): number | null {
  if (typeof username !== "string" || username.length > 40) return null;
  const lower = username.toLowerCase();
  if (!lower.startsWith(prefix)) return null;
  const rest = lower.slice(prefix.length);
  if (!/^\d{1,10}$/.test(rest)) return null;
  const id = Number(rest);
  return Number.isSafeInteger(id) && id > 0 && ambUsername(prefix, id) === lower ? id : null;
}

/**
 * Whether a catalog sync closes a provider whose games could not be read, even on a second try: only when AMB itself
 * answered with an error (not when no answer came, nor when it refused this server's address), and only while most
 * providers did sync (when half or more fail, the trouble is AMB's or ours, not theirs). A closed provider leaves
 * the member site's lobby until a sync reads its games again.
 */
export const closesOnFailure = (kind: "unreachable" | "refused" | "answer" | null, failed: number, total: number) =>
  kind === "answer" && failed * 2 < total;
