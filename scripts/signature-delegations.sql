CREATE TABLE IF NOT EXISTS public.signature_delegations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  can_sign_leaves BOOLEAN NOT NULL DEFAULT false,
  can_sign_salary_raises BOOLEAN NOT NULL DEFAULT false,
  can_sign_authorizations BOOLEAN NOT NULL DEFAULT false,
  spending_limit_htg NUMERIC NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
ALTER TABLE public.signature_delegations
  ADD COLUMN IF NOT EXISTS can_sign_signature_auth BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS signature_delegations_org_user_idx
  ON public.signature_delegations (organization_id, user_id);
ALTER TABLE public.signature_delegations ENABLE ROW LEVEL SECURITY;
NOTIFY pgrst, 'reload schema';
