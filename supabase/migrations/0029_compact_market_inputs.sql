-- Compact inputs for market math that ran on full row scans: one row per group with arrays,
-- instead of one JSON object per listing / comparable. Cuts the egress of each read ~5x.

-- Local asking-price medians (src/lib/localMarket.ts). Arrays stay index-aligned, nulls included.
create or replace function local_market_inputs()
returns table (ward text, "propertyType" text, prices float8[], areas float8[], "landSizes" float8[])
language sql stable
as $$
  select l.ward, l."propertyType", array_agg(l.price), array_agg(l.area), array_agg(l."landSize")
  from listings l
  where l.price > 0 and coalesce(l."dealType", 'buy') <> 'rent'
  group by l.ward, l."propertyType"
$$;

-- MLIT comparables for deal-score benchmarks (src/lib/dealScore.ts): only the fields it reads,
-- as [price, area, type, station, buildYear] tuples. landprice:* cache rows are not comparables.
create or replace function mlit_comparables()
returns table (ward text, comparables jsonb)
language sql stable
as $$
  select h.ward,
    (select jsonb_agg(jsonb_build_array(c->'price', c->'area', c->'type', c->'station', c->'buildYear'))
     from jsonb_array_elements(h.comparables) c)
  from "historicalData" h
  where h.ward not like 'landprice:%' and jsonb_typeof(h.comparables) = 'array'
$$;

notify pgrst, 'reload schema';
