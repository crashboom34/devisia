\set ON_ERROR_STOP on
-- Disposable database only. Each synthetic organization shares its owner's UUID.
insert into auth.users(id, email, raw_user_meta_data) values
  ('13700000-0000-4000-8000-000000000001', 'commercial-super-admin@example.test', '{"company_name":"Administration témoin"}'),
  ('13700000-0000-4000-8000-000000000002', 'commercial-starter@example.test', '{"company_name":"Atelier Starter"}'),
  ('13700000-0000-4000-8000-000000000003', 'commercial-business@example.test', '{"company_name":"Entreprise Business"}'),
  ('13700000-0000-4000-8000-000000000004', 'commercial-pro@example.test', '{"company_name":"Entreprise Pro"}'),
  ('13700000-0000-4000-8000-000000000005', 'commercial-member@example.test', '{"company_name":"Entreprise membre"}');

insert into public.admin_users(user_id, role) values
  ('13700000-0000-4000-8000-000000000001', 'super_admin'),
  ('13700000-0000-4000-8000-000000000003', 'admin');

insert into public.organization_members(organization_id, user_id, role) values
  ('13700000-0000-4000-8000-000000000002', '13700000-0000-4000-8000-000000000005', 'member');

insert into public.user_subscriptions(user_id, tier_id, status, current_period_start, current_period_end)
select seed.actor::uuid, t.id, 'active', now() - interval '1 day', now() + interval '30 days'
from (values
  ('13700000-0000-4000-8000-000000000002', 'starter'),
  ('13700000-0000-4000-8000-000000000003', 'business'),
  ('13700000-0000-4000-8000-000000000004', 'pro')
) seed(actor, tier) join public.subscription_tiers t on t.name=seed.tier
on conflict (user_id) where status='active' do update
  set tier_id=excluded.tier_id, current_period_start=excluded.current_period_start, current_period_end=excluded.current_period_end;

insert into public.projects(id, title, organization_id, user_id) values
  ('13700000-0000-4000-9000-000000000002', 'Chantier Starter', '13700000-0000-4000-8000-000000000002', '13700000-0000-4000-8000-000000000002'),
  ('13700000-0000-4000-9000-000000000003', 'Chantier Business', '13700000-0000-4000-8000-000000000003', '13700000-0000-4000-8000-000000000003');

insert into public.estimates(id, project_id, user_id, organization_id, quote_status, is_active, total_ht, total_tva, total_ttc, client_name)
values ('13700000-0000-4000-a000-000000000002', '13700000-0000-4000-9000-000000000002',
  '13700000-0000-4000-8000-000000000002', '13700000-0000-4000-8000-000000000002',
  'accepted', false, 1250, 250, 1500, 'Client synthétique');
