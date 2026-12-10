-- CES 2027 landing page (wrenchli.net/ces) contact capture.
-- Stores name, email, company only, per the build brief of Dec 10, 2026.
-- Mirrors the public form-table pattern used by contact_submissions:
-- anonymous and authenticated visitors may insert; reads, updates, and
-- deletes are admin-only.

CREATE TABLE public.ces_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.ces_contacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anon can submit CES contact"
  ON public.ces_contacts FOR INSERT
  TO anon
  WITH CHECK (true);

CREATE POLICY "Authenticated can submit CES contact"
  ON public.ces_contacts FOR INSERT
  TO authenticated
  WITH CHECK (true);

CREATE POLICY "Only admins can read CES contacts"
  ON public.ces_contacts FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Only admins can update CES contacts"
  ON public.ces_contacts FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Only admins can delete CES contacts"
  ON public.ces_contacts FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
