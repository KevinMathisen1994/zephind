import assert from "node:assert/strict";
import { extractDetailsFromHits, parseBcrFar } from "./propertyDetail";
import { deriveFields } from "../lib/listingSpecs";

// Spellings seen in stored specs and detail pages.
const cases: [string, number | undefined, number | undefined][] = [
  ["建ペい率：50％、容積率：100％", 50, 100],
  ["建ぺい率：40/容積率：80", 40, 80],
  ["建蔽率40％ 容積率80％", 40, 80],
  ["建ぺい率/50％ 容積率/100％", 50, 100],
  ["60%／200%", 60, 200],
  ["建ぺい率― 容積率―", undefined, undefined],
  // Two zones per ratio: the first zone of each, never 80 → 容積率.
  ["建ぺい率80%・60% 容積率300%・200%", 80, 300],
  ["建ぺい率60%・40％、容積率200%・80％", 60, 200],
  ["建ペい率：60％・40％、容積率：200％・80％", 60, 200],
  ["建ぺい率・容積率 60％・40％／200％・80％", 60, 200],
  ["80%・60%", 80, undefined],
  // Bare values from the cell next to the label.
  ["建ぺい率40/80", 40, 80],
  ["建ぺい率60%", 60, undefined],
  ["容積率400%", undefined, 400],
  // Reversed label, and 楽天's swapped labels.
  ["容積率／建ぺい率200%／60%", 60, 200],
  ["建ぺい率200% 容積率60%", 60, 200],
  ["建ぺい率：STAGE1・3・4：60％（緩和10％を適用済み）、STAGE2：70％、容積率：150%", 60, 150],
  ["建ぺい率：(1)60%（※+10%）(2)80％、容積率：(1)160%(2)240％", 60, 160],
  ["50（60・70）％", 50, undefined],
  ["土地面積63.17㎡（約19.10坪）：実測建ぺい率／容積率60%／160%", 60, 160],
];
for (const [text, bcr, far] of cases) {
  assert.deepEqual(parseBcrFar(text), { bcr, far }, text);
}

assert.equal(deriveFields({ "建ぺい率／容積率": "40%／80%" }).buildingCoverageRatio, 40);
assert.equal(deriveFields({ "建ぺい率･容積率": "建ペい率：60％、容積率：160％" }).floorAreaRatio, 160);
// 三井/東急 split labels with zones.
const zoned = deriveFields({ "建ぺい率": "80％・60％", "容積率": "240％・160％ 前面道路幅員制限による" });
assert.deepEqual([zoned.buildingCoverageRatio, zoned.floorAreaRatio], [80, 240]);
assert.deepEqual(deriveFields({ "容積率": "100％" }).buildingCoverageRatio, undefined);
console.log("parseBcrFar ok");

// Detail-page scan hits as read from ノムコムプロ, みずほ and 大京 (2026-12-14).
const scan = (hits: { label: string; inline: string; sibling: string; parent: string }[]) => {
  const d = extractDetailsFromHits(hits);
  return [d.buildingCoverageRatio, d.floorAreaRatio];
};
assert.deepEqual(scan([
  { label: "建ぺい率", inline: "", sibling: "60%", parent: "建ぺい率 60% 容積率 400%" },
  { label: "容積率", inline: "", sibling: "400%", parent: "建ぺい率 60% 容積率 400%" },
]), [60, 400]);
assert.deepEqual(scan([
  { label: "建ぺい率", inline: "／容積率", sibling: "60%／160%", parent: "実測建ぺい率／容積率60%／160%" },
]), [60, 160]);
assert.deepEqual(scan([
  { label: "容積率", inline: "", sibling: "300%", parent: "容積率 300%" },
  { label: "建ぺい率", inline: "", sibling: "60%", parent: "建ぺい率 60%" },
]), [60, 300]);
assert.deepEqual(scan([{ label: "建ぺい率", inline: "", sibling: "40/80", parent: "" }]), [40, 80]);
console.log("extractDetailsFromHits bcr ok");
