-- GPS is the only way to check in. The app creates visits with the service role after
-- checking the location, so signed-in users no longer need to create visit rows.
-- Apply only after the matching app code is deployed: older code inserts remote visits directly.

drop policy if exists "promoters can create own visit reports" on public.visit_reports;
revoke insert on table public.visit_reports from authenticated;
