-- Only managers and admins may approve a visit. A promoter's own login can now only
-- create and edit draft visits; the app submits and reviews with the service role.

alter policy "promoters can create own visit reports" on public.visit_reports
with check (
  tenant_id = public.current_app_tenant_id()
  and promoter_user_id = public.current_app_user_id()
  and check_in_type = 'remote'
  and status = 'draft'
  and checked_out_at is null
  and reviewed_by_user_id is null
  and reviewed_at is null
);

alter policy "promoters can update own draft visit reports" on public.visit_reports
with check (
  tenant_id = public.current_app_tenant_id()
  and promoter_user_id = public.current_app_user_id()
  and status = 'draft'
  and reviewed_by_user_id is null
  and reviewed_at is null
);
