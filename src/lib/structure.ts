/**
 * Listing structureType codes (set by parseStructure in the scraper) and how the
 * UI names them. Portals write the same structure several ways (鉄骨造 / S造), so
 * search accepts every alias.
 */
const STRUCTURES: Record<string, { label: string; aliases: string[] }> = {
  S: { label: "S造", aliases: ["s", "s造", "鉄骨造"] },
  RC: { label: "RC造", aliases: ["rc", "rc造", "鉄筋コンクリート", "鉄筋コンクリート造"] },
  SRC: { label: "SRC造", aliases: ["src", "src造", "鉄骨鉄筋コンクリート", "鉄骨鉄筋コンクリート造"] },
  木造: { label: "木造", aliases: ["木造", "w造"] },
  軽量鉄骨: { label: "軽量鉄骨造", aliases: ["軽量鉄骨", "軽量鉄骨造"] },
};

export const structureLabel = (code: string | null | undefined): string | undefined =>
  code ? (STRUCTURES[code]?.label ?? code) : undefined;

/** The code a search word names exactly (鉄骨造 → S), so "RC造" does not also match SRC. Expects a lowercased NFKC term. */
export function structureCodeForTerm(term: string): string | undefined {
  return Object.keys(STRUCTURES).find((code) => STRUCTURES[code].aliases.includes(term));
}

/** Structures offered once a 一棟 type is picked in the order form, per the client's list. */
const OPTIONS_BY_TYPE: Record<string, string[]> = {
  ビル: ["S", "RC", "SRC"],
  一棟マンション: ["S", "RC", "SRC"],
  アパート: ["木造", "軽量鉄骨", "S"],
};
const OPTION_ORDER = ["S", "RC", "SRC", "木造", "軽量鉄骨"];

export function structureOptionsFor(propertyTypes: string[]): string[] {
  const offered = new Set(propertyTypes.flatMap((t) => OPTIONS_BY_TYPE[t] ?? []));
  return OPTION_ORDER.filter((code) => offered.has(code));
}
