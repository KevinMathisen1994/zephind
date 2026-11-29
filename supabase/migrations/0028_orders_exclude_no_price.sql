-- Null means include listings without a price (金額相談), so existing orders keep today's behavior.
alter table "orders" add column if not exists "excludeNoPrice" boolean;
