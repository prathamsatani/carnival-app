-- Removes everything script/loadtest.ts created. Before the party only: it deletes ledger rows,
-- which the app itself never does.  psql "$DATABASE_URL" -f script/loadtest-cleanup.sql
BEGIN;
CREATE TEMP TABLE lt AS SELECT id FROM attendees WHERE full_name LIKE 'Loadtest %';
DELETE FROM ledger WHERE attendee_id IN (SELECT id FROM lt);
DELETE FROM plays WHERE attendee_id IN (SELECT id FROM lt);
DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE attendee_id IN (SELECT id FROM lt));
DELETE FROM orders WHERE attendee_id IN (SELECT id FROM lt);
DELETE FROM sessions WHERE attendee_id IN (SELECT id FROM lt);
DELETE FROM attendees WHERE id IN (SELECT id FROM lt);
COMMIT;
