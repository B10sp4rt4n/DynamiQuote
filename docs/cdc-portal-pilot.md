# SynAppsSys portal pilot

`/portal` is a server-authenticated, read-only workspace in the existing Cotiza
deployment. A single selected proposal is preserved in the URL across Inicio,
Comercial, Fiscal, Inteligencia and Administración, including refresh and history.
There are no synthetic records in the deployed portal.

## Source and access boundary

- Clerk verifies Cotiza's session. The gateway pins its issuer and requires the
  exact active `app_users.user_id`, assigned SynAppsSys tenant and admin role.
  Bootstrap, email/name fallback and cross-tenant superadmin overrides do not apply.
- CIMA has a different Clerk instance. An explicit, revocable delegation binds the
  verified Cotiza issuer/subject/tenant to one existing active CIMA membership.
  This does not merge users or provide SSO for the standalone applications.
- CIMA's database login has EXECUTE on `cdc_portal.read_evidence` only, with no
  source-table SELECT, write privileges, superuser membership or RLS bypass.
  The SECURITY DEFINER function fixes its search path and rechecks the delegated
  CIMA user, membership, company and role on every read.
- The server validates the snapshot's canonical SHA-256, schema, tenant/company,
  RFC and unique proposal/draft/UUID references. Current Cotiza records are read
  with both tenant ID and the bounded list of proposals from that verified cut.
  No raw XML, account subject, source credentials or complete snapshot reach the UI.

## Freshness and limits

The first seven cases come from the existing verified `suite-trace/1` cut.
Digestor evidence retains its capture date. Cotiza proposal references/statuses
and CIMA documents/status observations are read on each request. Refresh does not
create a new Digestor cut or query the SAT. Changed identifiers, amounts, RFC,
currency or conflicting cancellation observations are visible as discrepancies.
PUE/PPD does not imply paid, REP complete or bank reconciliation. Cancelled
documents remain visible as historical evidence; no revenue aggregation is made.
An unknown operation is rejected visibly, never replaced with another proposal.

## Deployment

Preview-only, scoped to `feat/cdc-suite-foundation`, on the existing DynamiQuote
Vercel project. Production feature activation is deliberately absent.

Server environment:

- `CDC_PORTAL_PREVIEW_ENABLED=true`
- `CDC_PORTAL_CLERK_ISSUER` — issuer of the verified Cotiza Clerk session
- `CDC_PORTAL_CIMA_DATABASE_URL` — restricted pooled connection, Secret

Apply `docs/sql/cima/019_cdc_portal_reader.sql` to a CIMA test branch, then test
denials, revocation and runtime privileges before applying the same additive
migration to production. Provision `cdc_portal_reader` using read_only access to
the function-only `cdc_portal` schema, and grant the function EXECUTE explicitly.
Apply the explicit pilot delegation separately; it is never inferred at login.

To disable the preview remove/disable the flag. To revoke CIMA access set the
matching grant's active flag false or deactivate its CIMA user/membership. No
source commercial/fiscal records are modified by the portal.

## Verification

The preview must stay compatible with the active Cotiza policy schema. In
particular `customerEvidenceRequired=true` is already persisted for SynAppsSys.
An older preview rejected it while loading the dashboard layout, so the portal's
proposal link reached a page that could not render. The branch now includes the
current Cotiza confirmation flow, including enforcement of the written-evidence
requirement. Compatibility tests exercise the saved policy reader and the
confirmation gate; they do not strip unknown settings or alter tenant policies.

Unit tests cover verified identity, wrong issuer/tenant, inactive roles, disabled
flag, production isolation, hash tampering, case scope, unexpected documents,
current-proposal filtering, cancellation, currencies and decimal tolerances.
`scripts/check_cdc_portal_ui.mjs` renders the actual React component with isolated
synthetic fixtures in CI at 1360px and 390px, checking context across views,
refresh, exact proposal links, unknown operations and horizontal overflow.
Its screenshots contain synthetic data only and are separate from source checks.
