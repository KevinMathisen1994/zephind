import assert from "node:assert/strict";
import { parseStructure } from "./propertyDetail";
import { hardFilter } from "./propertyMatcher";

const code = (t: string) => parseStructure(t)?.structureType;

// Every spelling the portals and broker emails use maps to one code.
const cases: [string, string | undefined][] = [
  ["S造", "S"], ["鉄骨造", "S"], ["重量鉄骨造", "S"], ["S", "S"], ["S3F", "S"], ["S8F/B1F", "S"],
  ["RC造", "RC"], ["RC", "RC"], ["鉄筋コンクリート造", "RC"], ["ＲＣ造", "RC"], ["鉄筋コンクリート造陸屋根地下1階付3階建", "RC"],
  ["SRC造", "SRC"], ["SRC", "SRC"], ["鉄骨鉄筋コンクリート造", "SRC"], ["ＳＲＣ造", "SRC"],
  ["軽量鉄骨造", "軽量鉄骨"],
  ["木造", "木造"], ["W造", "木造"], ["W2F", "木造"], ["W", "木造"],
  ["その他", undefined], ["", undefined],
];
for (const [text, want] of cases) {
  assert.equal(code(text), want, `parseStructure(${JSON.stringify(text)})`);
}

// An S造-only order keeps S and drops RC/SRC; an RC order drops SRC and the reverse.
const l = (structureType: string) => ({ title: "x", address: "東京都港区", ward: "港区", price: 10000, url: structureType, source: "s", structureType } as any);
const all = ["S", "RC", "SRC", "木造", "軽量鉄骨"].map(l);
const passing = (structureTypes: string[]) =>
  hardFilter(all, [{ structureTypes } as any]).passed.map((x: any) => x.structureType);
assert.deepEqual(passing(["S"]), ["S"]);
assert.deepEqual(passing(["RC"]), ["RC"]);
assert.deepEqual(passing(["SRC"]), ["SRC"]);
assert.deepEqual(passing(["RC", "SRC"]), ["RC", "SRC"]);
assert.deepEqual(passing(["木造", "軽量鉄骨"]), ["木造", "軽量鉄骨"]);

console.log("parseStructure.test: ok");
