-- Share tokens for anonymized customer property links (/p/:token)
create table if not exists "customerShareLinks" (
  "_id" uuid primary key default gen_random_uuid(),
  "_creationTime" double precision not null default (extract(epoch from now()) * 1000),
  "token" text not null unique,
  "userId" text not null,
  "customerId" text not null,
  "orderId" text not null,
  "listingId" text not null
);

create index if not exists "customer_share_links_token_idx" on "customerShareLinks" ("token");
create unique index if not exists "customer_share_links_unique_idx"
  on "customerShareLinks" ("customerId", "orderId", "listingId");

-- Customer interest & messaging threads for shared properties
create table if not exists "customerInquiries" (
  "_id" uuid primary key default gen_random_uuid(),
  "_creationTime" double precision not null default (extract(epoch from now()) * 1000),
  "userId" text not null,
  "customerId" text not null,
  "customerName" text,
  "customerEmail" text,
  "orderId" text,
  "orderName" text,
  "listingId" text not null,
  "shareToken" text not null,
  "interested" boolean not null default true,
  "status" text not null default 'new',
  "unreadByAgent" boolean not null default true,
  "lastMessageAt" double precision not null default (extract(epoch from now()) * 1000),
  "messages" jsonb not null default '[]'::jsonb
);

create index if not exists "customer_inquiries_user_idx" on "customerInquiries" ("userId", "lastMessageAt" desc);
create index if not exists "customer_inquiries_token_idx" on "customerInquiries" ("shareToken");
