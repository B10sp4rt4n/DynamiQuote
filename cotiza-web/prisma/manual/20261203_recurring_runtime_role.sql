-- Apply after R1/R2 as schema owner, first on an isolated copy of production.
-- Suscripciones enters this NOLOGIN role only inside its transaction.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cotiza_recurring_runtime') THEN
  CREATE ROLE cotiza_recurring_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cotiza_recurring_runtime'
   AND (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolcanlogin OR rolinherit)) THEN
  RAISE EXCEPTION 'Recurring runtime role has unexpected privileges';
 END IF;
END $$;
GRANT cotiza_recurring_runtime TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO cotiza_recurring_runtime;
GRANT SELECT ON tenants,tenant_capabilities,app_users,clients,client_contacts,proposals,quotes,formal_proposals TO cotiza_recurring_runtime;
-- PostgreSQL row locks require UPDATE on at least one column. Identity columns
-- are used only for locking; no role, capability or client field is writable.
GRANT UPDATE(tenant_id) ON tenants,tenant_capabilities TO cotiza_recurring_runtime;
GRANT UPDATE(user_id) ON app_users TO cotiza_recurring_runtime;
GRANT UPDATE(client_id) ON clients TO cotiza_recurring_runtime;
GRANT SELECT,INSERT ON recurring_counters,recurring_agreements,recurring_agreement_versions,recurring_periods,recurring_events,
 recurring_invoice_links,recurring_invoice_observations TO cotiza_recurring_runtime;
GRANT UPDATE ON recurring_counters,recurring_agreements TO cotiza_recurring_runtime;
COMMIT;
