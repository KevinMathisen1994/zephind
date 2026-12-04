-- Counts skip the same listings the match lists drop (scraper-service/src/api/matching.ts STALE_MS):
-- scraped listings no scrape has seen for 14 days. Without this the header said 90件 over a 60-row list.
create or replace function matching_summary(p_user_id text)
returns table("orderId" text, total bigint, "new24h" bigint, "high" bigint, "new24hHigh" bigint)
language sql
stable
as $$
  with m as (
    select m."orderId",
           m."_creationTime" > extract(epoch from now()) * 1000 - 86400000 as fresh,
           coalesce(m."score", substring(m."evaluation" from '評価[：:\s]*(\d+)')::double precision) >= 80 as hi
      from "matching" m
      left join "listings" l on l."_id" = m."listingId"
     where m."userId" = p_user_id
       and not (l."source" is distinct from 'email'
                and l."lastSeenAt" is not null
                and l."lastSeenAt" < extract(epoch from now()) * 1000 - 14 * 86400000)
  )
  select "orderId",
         count(*),
         count(*) filter (where fresh),
         count(*) filter (where hi),
         count(*) filter (where fresh and hi)
    from m
   group by "orderId";
$$;
