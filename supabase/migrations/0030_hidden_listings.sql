-- Listings a user hid from search results (非表示). dupKey (address|price|area) also hides the
-- same property scraped from another portal under a different listing row.
create table if not exists "hiddenListings" (
  "_id" text primary key default gen_random_uuid()::text,
  "_creationTime" double precision not null default zephind_now_ms(),
  "userId" text not null,
  "listingId" text not null,
  "dupKey" text,
  "hiddenAt" bigint
);

create unique index if not exists "hiddenListings_by_user_and_listing" on "hiddenListings" ("userId", "listingId");

alter table public."hiddenListings" enable row level security;
alter table public."hiddenListings" force row level security;
