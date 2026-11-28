-- Explicit delegation for the authorized SynAppsSys pilot. This does not merge
-- Clerk accounts or match identities by email/name at request time.
INSERT INTO public.cdc_portal_read_grants
  (issuer,subject,cotiza_tenant_id,membership_id,cima_subject,grant_reference)
VALUES (
  'https://eminent-mallard-73.clerk.accounts.dev',
  'user_3D45SeGQqBoyBe8v3XvOu39QdWH',
  '389b6cc1-2f8d-4fe4-bc3d-f50f92df3157',
  'fa9c6065-34cc-47ab-8685-9ddbbe254c23',
  'user_3I1FzgfSqKQd9lhyt4RSWqEzQBA',
  'SynAppsSys portal pilot; user authorization 2026-11-28; DynamiQuote PR134'
) ON CONFLICT (issuer,subject,cotiza_tenant_id) DO NOTHING;
