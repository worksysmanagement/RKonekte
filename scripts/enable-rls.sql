-- ====================================================
-- SUPABASE SECURITY HARDENING: ENABLE ROW LEVEL SECURITY (RLS)
-- ====================================================
-- Description:
-- Résout l'alerte critique Supabase "Table publicly accessible (rls_disabled_in_public)"
-- et verrouille les politiques trop permissives ({public}) vers {service_role} uniquement.
-- En activant RLS et en limitant les politiques à TO service_role :
--   - Toute requête anonyme ou directe (clé anon / authenticated) est strictement bloquée.
--   - L'application Next.js utilise la clé SUPABASE_SERVICE_ROLE_KEY côté serveur
--     et continue de fonctionner normalement sans aucune interruption.

-- 1. Activer RLS sur toutes les tables du schéma public
ALTER TABLE IF EXISTS public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.notification_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.organization_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.bank_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.company_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.platform_subscription_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.subscription_renewals ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.revenue_sharing_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.revenue_sharing_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.signature_delegations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.customer_feedback_qr ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.customer_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.administrative_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.administrative_document_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.cash_rubriques ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.cashier_daily_entries ENABLE ROW LEVEL SECURITY;

-- 2. Supprimer les anciennes politiques permissives ({public}) et recréer strictement TO service_role
DO $$
DECLARE
  pol RECORD;
  tbl TEXT;
  all_tables TEXT[] := ARRAY[
    'organizations',
    'users',
    'employees',
    'leave_requests',
    'audit_logs',
    'notification_logs',
    'branches',
    'organization_roles',
    'bank_accounts',
    'bank_transactions',
    'company_events',
    'platform_subscription_settings',
    'subscription_renewals',
    'revenue_sharing_configs',
    'revenue_sharing_proposals',
    'signature_delegations',
    'customer_feedback_qr',
    'customer_feedback',
    'administrative_documents',
    'administrative_document_recipients',
    'cash_rubriques',
    'cashier_daily_entries'
  ];
BEGIN
  -- Supprimer toute politique existante qui autorise {public}, anon ou authenticated sur nos tables
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = ANY(all_tables)
      AND (roles @> ARRAY['public']::name[] OR roles @> ARRAY['anon']::name[] OR roles @> ARRAY['authenticated']::name[])
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;

  -- S'assurer que chaque table existante dispose d'une politique dédiée strictement à service_role
  FOREACH tbl IN ARRAY all_tables
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = tbl
    ) THEN
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = tbl
          AND policyname = ('service_role_' || tbl)
      ) THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
          'service_role_' || tbl,
          tbl
        );
      END IF;
    END IF;
  END LOOP;
END $$;
