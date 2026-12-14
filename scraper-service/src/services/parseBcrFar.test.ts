import assert from "node:assert/strict";
import { extractDetailsFromHits, parseBcrFar } from "./propertyDetail";
import { deriveFields } from "../lib/listingSpecs";

// Spellings seen in stored specs (SUUMO, 三菱UFJ, ノムコム).
const cases: [string, number | undefined, number | undefined][] = [
  ["建ペい率：50％、容積率：100％", 50, 100],
  ["建ぺい率：40/容積率：80", 40, 80],
  ["建蔽率40％ 容積率80％", 40, 80],
  ["建ぺい率/50％ 容積率/100％", 50, 100],
  ["60%／200%", 60, 200],
  ["建ぺい率― 容積率―", undefined, undefined],
];
for (const [text, bcr, far] of cases) {
  assert.deepEqual(parseBcrFar(text), { bcr, far }, text);
}

assert.equal(deriveFields({ "建ぺい率／容積率": "40%／80%" }).buildingCoverageRatio, 40);
assert.equal(deriveFields({ "建ぺい率･容積率": "建ペい率：60％、容積率：160％" }).floorAreaRatio, 160);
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
console.log("extractDetailsFromHits bcr ok");
