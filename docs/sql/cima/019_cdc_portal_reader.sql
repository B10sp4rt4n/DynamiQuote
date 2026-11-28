-- Additive, read-only gateway. Apply to a test branch before production.
-- The runtime role gets EXECUTE only; no access to CIMA source tables.
CREATE SCHEMA IF NOT EXISTS cdc_portal;
REVOKE ALL ON SCHEMA cdc_portal FROM PUBLIC;

CREATE TABLE IF NOT EXISTS public.cdc_portal_read_grants (
  issuer text NOT NULL,
  subject text NOT NULL,
  cotiza_tenant_id text NOT NULL,
  membership_id uuid NOT NULL REFERENCES public.user_empresas(membership_id),
  cima_subject text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  granted_at timestamptz NOT NULL DEFAULT now(),
  grant_reference text NOT NULL,
  PRIMARY KEY (issuer, subject, cotiza_tenant_id)
);
REVOKE ALL ON public.cdc_portal_read_grants FROM PUBLIC;

CREATE OR REPLACE FUNCTION cdc_portal.read_evidence(
  p_issuer text, p_subject text, p_cotiza_tenant_id text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $fn$
DECLARE
  company uuid;
  company_rfc text;
  cut record;
  documents jsonb;
  observations jsonb;
BEGIN
  SELECT e.id, e.rfc INTO company, company_rfc
  FROM public.cdc_portal_read_grants g
  JOIN public.user_empresas ue ON ue.membership_id = g.membership_id
  JOIN public.users u ON u.username = ue.username
  JOIN public.empresas e ON e.id = ue.empresa_id
  WHERE g.issuer = p_issuer AND g.subject = p_subject
    AND g.cotiza_tenant_id = p_cotiza_tenant_id AND g.active
    AND u.clerk_user_id = g.cima_subject AND u.is_active
    AND ue.status = 'active' AND ue.role = 'admin' AND e.status = 'activo';
  IF company IS NULL THEN RETURN NULL; END IF;

  SELECT s.payload, s.payload_sha256, s.captured_at INTO cut
  FROM public.cima_suite_trace_snapshots s
  WHERE s.empresa_id = company
  ORDER BY s.captured_at DESC, s.snapshot_id DESC LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'no_snapshot'); END IF;
  IF cut.payload->>'empresa_id' IS DISTINCT FROM company::text
    OR cut.payload->'source_scope'->>'cotiza_tenant_id' IS DISTINCT FROM p_cotiza_tenant_id
    OR cut.payload->'source_scope'->>'rfc' IS DISTINCT FROM company_rfc
    OR cut.payload->>'schema_version' IS DISTINCT FROM 'suite-trace/1'
    OR jsonb_typeof(cut.payload->'cases') IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION 'Invalid portal evidence scope'; END IF;
  IF jsonb_array_length(cut.payload->'cases') > 50 THEN
    RAISE EXCEPTION 'Portal evidence exceeds pilot limit';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'uuid', lower(v.uuid_sat), 'total', v.total::text, 'currency', v.moneda,
    'status', v.estatus, 'emitterRfc', v.emisor_rfc,
    'method', v.metodo_pago, 'hasXml', length(coalesce(v.xml_original, '')) > 0,
    'updatedAt', v.updated_at, 'createdAt', v.created_at
  )), '[]'::jsonb) INTO documents
  FROM public.cfdi_ventas v
  WHERE v.empresa_id = company AND lower(v.uuid_sat) IN (
    SELECT lower(c->>'invoice_uuid') FROM jsonb_array_elements(cut.payload->'cases') c
  );
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'uuid', lower(s.uuid_sat::text), 'status', s.status,
    'checkedAt', s.checked_at, 'source', s.source_reference
  )), '[]'::jsonb) INTO observations
  FROM public.cfdi_document_status s
  WHERE s.empresa_id = company AND lower(s.uuid_sat::text) IN (
    SELECT lower(c->>'invoice_uuid') FROM jsonb_array_elements(cut.payload->'cases') c
  );
  RETURN jsonb_build_object('state', 'ready', 'empresaId', company,
    'rfc', company_rfc, 'payload', cut.payload,
    'payloadSha256', cut.payload_sha256, 'capturedAt', cut.captured_at,
    'documents', documents, 'observations', observations, 'readAt', current_timestamp);
END
$fn$;
REVOKE ALL ON FUNCTION cdc_portal.read_evidence(text, text, text) FROM PUBLIC;
-- Provision a restricted login with schemas=['cdc_portal'], access='read_only'.
-- Then GRANT USAGE ON SCHEMA cdc_portal TO cdc_portal_reader;
-- GRANT EXECUTE ON FUNCTION cdc_portal.read_evidence(text,text,text) TO cdc_portal_reader;
