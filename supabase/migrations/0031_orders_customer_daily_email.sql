-- Per-order opt-in for daily anonymized match emails sent directly to the linked customer.
alter table "orders" add column if not exists "sendCustomerEmail" boolean;
alter table "orders" add column if not exists "lastCustomerDigestAt" double precision;
