import assert from "node:assert/strict";
import { matchOrders } from "./hardFilter.js";
import { hardFilter } from "../services/propertyMatcher";
const l = (price: any) => ({ title: "x", address: "東京都練馬区", ward: "練馬区", price, url: "u", source: "s" } as any);
const c = { priceMin: 5000, priceMax: 9000 };
const ex = { ...c, excludeNoPrice: true };
for (const p of [null, 0]) {
  assert.equal(matchOrders(l(p), [c]).matchedOrderIndices.length, 1);
  assert.equal(matchOrders(l(p), [ex]).matchedOrderIndices.length, 0);
  assert.equal(hardFilter([l(p)], [c as any]).passed.length, 1);
  assert.equal(hardFilter([l(p)], [ex as any]).passed.length, 0);
}
assert.equal(matchOrders(l(6000), [ex]).matchedOrderIndices.length, 1);
assert.equal(hardFilter([l(6000)], [ex as any]).passed.length, 1);
assert.equal(hardFilter([l(4000)], [ex as any]).passed.length, 0);
console.log("excludeNoPrice ok");
