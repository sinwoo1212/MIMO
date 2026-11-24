-- Insert before migration 002 to prove existing requests survive the upgrade.
insert into public.mimo_friend_requests(id, sender_id, recipient_id) values (
 '10000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002');
