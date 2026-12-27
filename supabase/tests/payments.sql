-- Buying, refunds and payouts. Uses the helpers from security.sql.
\set ON_ERROR_STOP on
\set QUIET on
\echo == Payments
insert into auth.users values ('eeeeeeee-0000-0000-0000-000000000005'),('ffffffff-0000-0000-0000-000000000006');
set role authenticated; set request.uid = 'eeeeeeee-0000-0000-0000-000000000005';
select public.accept_terms(public.current_terms());
insert into public.stores (user_id,name,handle) values (auth.uid(),'Eva','eva');
select public.save_map('rome','Rome',jsonb_build_object('places',(select jsonb_agg(p - 'photos') from jsonb_array_elements(t.places()) p),'listing','{"price":19.99,"currency":"EUR","description":"Hi","discount":{"code":"X","percent":25}}'::jsonb),0);
select public.publish_map('rome');
select t.ok(public.my_listings()->0->>'changed' = 'false' and public.my_listings()->0->>'live' = 'true', 'a map just published has no changes waiting');
select public.save_map('rome','Rome',(select jsonb_set(doc,'{places,1,visited}','false') from public.maps where id='rome'),1);
select t.ok(public.my_listings()->0->>'changed' = 'false', 'the creator''s private marks don''t count as a change');
select public.save_map('rome','Rome',(select jsonb_set(doc,'{places,1,note}','"new tip"') from public.maps where id='rome'),2);
select t.ok(public.my_listings()->0->>'changed' = 'true', 'an edited note does');
select public.save_map('rome','Rome',(select jsonb_set(doc,'{listing,description}','"Hello"') from public.maps where id='rome'),3);
select public.publish_map('rome');
select t.ok(public.my_listings()->0->>'changed' = 'false', 'publishing clears it');
select t.refused(q, 'permission denied', 'a signed-in person can''t: ' || q) from unnest(array['select * from public.orders','select * from public.payouts','select public.pay_order(''s'',''p'')',
  'select public.open_order(''s'',gen_random_uuid(),auth.uid(),1,0,''eur'',true)','select public.set_payout(auth.uid(),true,''acct_1'',true)','select public.refund_order(''p'')','select public.checkout_info(gen_random_uuid(),auth.uid(),true)','select public.can_sell(gen_random_uuid(),true)']) q;
reset role;
\echo == Readable addresses
select t.ok(public.map_slug('Café & Bars!') = 'cafe-bars' and public.map_slug('Maya’s Paris') = 'mayas-paris' and public.map_slug('Salzburg זלצבורג') = 'salzburg', 'names become plain addresses');
select t.ok(public.map_slug('זלצבורג עם ילדים 🏔️') = 'זלצבורג-עם-ילדים' and public.map_slug('東京 カフェ') = normalize('東京-カフェ', NFC) and public.map_slug('🏔️') = 'map', 'other scripts keep their letters');
select t.ok((select slug from public.listings where map_id = 'rome') = 'rome' and public.find_map('EVA','Rome') = (select id from public.listings where map_id = 'rome'), 'a map opens by its store and name');
insert into public.listings (owner,map_id,title,price,currency,public) values ('eeeeeeee-0000-0000-0000-000000000005','rome2','ROME',0,'EUR','{}');
select t.ok((select slug from public.listings where map_id = 'rome2') = 'rome-2', 'a second map with the same name gets a number');
update public.listings set title = 'Rome at night' where map_id = 'rome2';
select t.ok((select slug from public.listings where map_id = 'rome2') = 'rome-at-night' and public.find_map('eva','rome-2') = public.find_map('eva','rome-at-night'), 'a new name gives a new address and the old one still works');
update public.listings set title = 'Rome' where map_id = 'rome2';
select t.ok((select slug from public.listings where map_id = 'rome2') = 'rome-2', 'the old name brings the old address back');
select t.ok(public.find_map('eva','nothing') is null and public.find_map('nobody','rome') is null, 'an unknown address opens nothing');
select t.ok(public.public_store('eva')#>>'{maps,0,slug}' is not null and public.public_map(public.find_map('eva','rome'))->>'slug' = 'rome', 'the pages know their address');
set role authenticated; set request.uid = 'eeeeeeee-0000-0000-0000-000000000005';
select t.ok(public.set_map_address('rome2', 'Rome: my FAVORITES!') = 'rome-my-favorites', 'the creator picks an address');
select t.refused(q, why, 'an address can''t be: ' || why) from (values ('select public.set_map_address(''rome2'',''rome'')','address_taken'),('select public.set_map_address(''rome2'','' - '')','address_empty'),('select public.set_map_address(''nope'',''x'')','map_not_found')) v(q, why);
set request.uid = 'ffffffff-0000-0000-0000-000000000006'; select t.refused('select public.set_map_address(''rome'',''mine'')', 'map_not_found', 'nobody changes someone else''s address');
reset role; update public.listings set title = 'Roma' where map_id = 'rome2';
select t.ok((select slug from public.listings where map_id = 'rome2') = 'rome-my-favorites' and public.find_map('eva','rome-2') = public.find_map('eva','rome-my-favorites'), 'a new name leaves it alone, and earlier addresses still work');
delete from public.listings where map_id = 'rome2';
create table t.r as select id from public.listings where map_id='rome'; grant select on t.r to authenticated, service_role;
set role anon;
select t.refused('select public.set_map_address(''rome'',''x'')', 'permission denied', 'a stranger can''t change an address');
select t.refused(q, 'permission denied', 'a stranger can''t: ' || q) from unnest(array['select * from public.orders','select * from public.payouts','select public.my_got_maps()','select public.my_listings()','select public.my_sales()','select public.pay_order(''s'',''p'')']) q;

set role service_role; set request.uid = '';
select t.ok(not public.can_sell((select id from t.r), true), 'nothing can be bought before the creator can be paid');
select public.set_payout('eeeeeeee-0000-0000-0000-000000000005', true, 'acct_1', false);
select t.ok(not public.can_sell((select id from t.r), true), 'nor while Stripe''s questions aren''t answered');
select t.ok(public.set_payout('eeeeeeee-0000-0000-0000-000000000005', true, 'acct_2', true)->>'account' = 'acct_1', 'a second account doesn''t replace the first');
select t.ok(not public.can_sell((select id from t.r), true), 'or make it ready');
select public.set_payout('eeeeeeee-0000-0000-0000-000000000005', true, 'acct_1', true);
select t.ok(public.can_sell((select id from t.r), true) and not public.can_sell((select id from t.r), false), 'then it can, and test mode stays separate');
create temp table ci as select public.checkout_info((select id from t.r), 'ffffffff-0000-0000-0000-000000000006', true) d;
select t.ok((select (d->>'amount')::int = 1499 and d->>'currency' = 'eur' and d->>'account' = 'acct_1' and d->>'has' = 'false' and d->>'agreed' = 'false' and d->>'mine' = 'false' from ci), 'the server works out the price: 25% off 19.99 is 14.99');
select public.open_order('cs_1', (select id from t.r), 'ffffffff-0000-0000-0000-000000000006', 1499, 150, 'eur', true);
select t.ok(public.checkout_info((select id from t.r), 'ffffffff-0000-0000-0000-000000000006', true)->'open' = '["cs_1"]', 'an unfinished payment is known');
set role authenticated; set request.uid = 'ffffffff-0000-0000-0000-000000000006';
select t.ok((select count(listing_id) from public.listing_content) = 0 and public.my_got_maps() = '[]', 'opening the payment page doesn''t open the map');
set role service_role;
select t.ok(public.pay_order('cs_nope','pi_x') is null, 'an unknown payment opens nothing');
select t.ok(public.pay_order('cs_1','pi_1') = (select id from t.r) and public.pay_order('cs_1','pi_1') = (select id from t.r), 'paying opens the map, and being told twice changes nothing');
set role authenticated;
select t.ok((select jsonb_array_length(doc->'places') from public.listing_content) = 5 and public.my_got_maps()->0->>'by' = 'Eva', 'the buyer has every place');
reset role; select t.ok(public.has_buyers('eeeeeeee-0000-0000-0000-000000000005'), 'the creator now has a buyer'); set role service_role;
select public.open_order('cs_2', (select id from t.r), 'ffffffff-0000-0000-0000-000000000006', 1499, 150, 'eur', true);
select public.pay_order('cs_2','pi_2');
select t.ok(public.refund_order('pi_2'), 'one of two payments is refunded');
set role authenticated; select t.ok(jsonb_array_length(public.my_got_maps()) = 1, 'the map stays, because the other one stands');
\echo == My sales
set request.uid = 'eeeeeeee-0000-0000-0000-000000000005';
select t.ok((select s->>'direct' = 'false' and jsonb_array_length(s->'sales') = 1 and s#>>'{sales,0,currency}' = 'EUR' and s#>>'{sales,0,sold}' = '1' and s#>>'{sales,0,paid}' = '1499' and s#>>'{sales,0,earned}' = '1349'
  and s#>>'{sales,0,months,0,paid}' = '1499' and s#>>'{sales,0,maps,0,map}' = 'rome' and s#>>'{sales,0,latest,0,title}' = 'Rome' from public.my_sales('Asia/Jerusalem') s), 'the creator sees what sold, without the refunded one');
set request.uid = 'ffffffff-0000-0000-0000-000000000006';
select t.ok(public.my_sales()->'sales' = '[]', 'the buyer has no sales');
set role service_role; select t.ok(public.refund_order('pi_1') and not public.refund_order('pi_zzz'), 'the other is refunded too');
select t.ok(public.pay_order('cs_1','pi_1') is null, 'a late message from Stripe doesn''t bring it back');
set role authenticated; select t.ok(public.my_got_maps() = '[]' and (select count(listing_id) from public.listing_content) = 0, 'and the map closes');
set role service_role;
select public.open_order('cs_t', (select id from t.r), 'ffffffff-0000-0000-0000-000000000006', 1499, 0, 'eur', false);
select public.pay_order('cs_t','pi_t');
reset role;
select t.ok(not public.has_buyers('eeeeeeee-0000-0000-0000-000000000005') and exists (select 1 from public.map_access where user_id='ffffffff-0000-0000-0000-000000000006' and source='gift' and revoked_at is null), 'a test payment isn''t counted as a sale');
delete from auth.users where id in ('eeeeeeee-0000-0000-0000-000000000005','ffffffff-0000-0000-0000-000000000006');
select t.ok((select count(*) from public.orders where seller is null and buyer is null and listing_id is null) = 3, 'the bookkeeping stays after the accounts are gone');
\echo ALL PAYMENTS PASSED
