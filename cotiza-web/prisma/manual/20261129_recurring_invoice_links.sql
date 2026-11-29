-- Additive R2: apply after recurring_services_r1, explicitly on the intended branch.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS recurring_invoice_links (
  tenant_id text NOT NULL,
  agreement_id uuid NOT NULL,
  coverage_start date NOT NULL,
  coverage_end date NOT NULL,
  link_id uuid NOT NULL,
  invoice_uuid uuid NOT NULL,
  proposal_id text NOT NULL,
  draft_id text NOT NULL,
  document_sha256 text NOT NULL CHECK(length(document_sha256)=64),
  snapshot jsonb NOT NULL,
  evidence text NOT NULL CHECK(length(trim(evidence))>=3),
  replaces_link_id uuid CHECK(replaces_link_id IS NULL OR replaces_link_id<>link_id),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,link_id),
  UNIQUE(tenant_id,invoice_uuid),
  UNIQUE(tenant_id,replaces_link_id),
  UNIQUE(tenant_id,agreement_id,coverage_start,coverage_end,link_id),
  FOREIGN KEY(tenant_id,agreement_id,coverage_start,coverage_end)
    REFERENCES recurring_periods(tenant_id,agreement_id,coverage_start,coverage_end),
  FOREIGN KEY(tenant_id,agreement_id,coverage_start,coverage_end,replaces_link_id)
    REFERENCES recurring_invoice_links(tenant_id,agreement_id,coverage_start,coverage_end,link_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS recurring_invoice_root
  ON recurring_invoice_links(tenant_id,agreement_id,coverage_start,coverage_end) WHERE replaces_link_id IS NULL;
CREATE TABLE IF NOT EXISTS recurring_invoice_observations (
  tenant_id text NOT NULL,
  link_id uuid NOT NULL,
  observation_id uuid NOT NULL,
  fiscal_state text NOT NULL CHECK(fiscal_state IN ('unverified','current','cancelled','cancellation_pending','unavailable')),
  observed_at timestamptz NOT NULL DEFAULT now(),
  sat_checked_at timestamptz,
  replacement_uuid uuid,
  payload jsonb NOT NULL,
  created_by text NOT NULL,
  PRIMARY KEY(tenant_id,observation_id),
  FOREIGN KEY(tenant_id,link_id) REFERENCES recurring_invoice_links(tenant_id,link_id)
);
CREATE INDEX IF NOT EXISTS recurring_invoice_observation_latest
  ON recurring_invoice_observations(tenant_id,link_id,observed_at DESC,observation_id DESC);
DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['recurring_invoice_links','recurring_invoice_observations'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',name);
    EXECUTE format('DROP POLICY IF EXISTS recurring_tenant_scope ON %I',name);
    EXECUTE format('CREATE POLICY recurring_tenant_scope ON %I USING (tenant_id=current_setting(''app.recurring_tenant_id'',true)) WITH CHECK (tenant_id=current_setting(''app.recurring_tenant_id'',true))',name);
    EXECUTE format('DROP TRIGGER IF EXISTS recurring_history_keep ON %I',name);
    EXECUTE format('CREATE TRIGGER recurring_history_keep BEFORE UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION recurring_immutable()',name);
  END LOOP;
END $$;
COMMIT;
