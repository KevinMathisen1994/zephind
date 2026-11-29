import assert from "node:assert/strict";
import { parseGeminiJson, priceFromText } from "./mailIngest";
import { emailPriceMan } from "../lib/mailData";

// Real failure from a sync: the unit glued onto a bare number.
const repaired = parseGeminiJson(
  '{"listings": [{"title": "日本橋小舟町事務所ビル", "address": "中央区日本橋小舟町8番13号", "price": 148000万円, "area": 948.2㎡, "yield": 3.08%, "walkMinutes": 5}]}',
);
assert.deepEqual(repaired.listings[0], {
  title: "日本橋小舟町事務所ビル", address: "中央区日本橋小舟町8番13号", price: 148000, area: 948.2, yield: 3.08, walkMinutes: 5,
});
assert.deepEqual(parseGeminiJson('{"listings": []}'), { listings: [] });
assert.throws(() => parseGeminiJson("not json"));
console.log("mailIngest.test ok");

{
  assert.equal(emailPriceMan(238000), 238000);
  assert.equal(emailPriceMan(2380000000), 238000);
  assert.equal(emailPriceMan(30000000), 3000);
  assert.equal(emailPriceMan(0), undefined);
  assert.equal(emailPriceMan("238000"), undefined);
  console.log("emailPriceMan ok");
}

{
  const [a, b, c, d] = priceFromText([
    { price: 25800, priceText: "25億8,000万円" },
    { price: 2380000000, priceText: "２３億８０００万円" },
    { price: null, priceText: "金額相談" },
    { price: 5000 },
  ]);
  assert.equal(a.price, 258000);
  assert.equal(b.price, 238000);
  assert.equal(c.price, null);
  assert.equal(d.price, 5000);
  console.log("priceFromText ok");
}
