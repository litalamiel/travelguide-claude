-- Acts as a stranger, a creator, a buyer and another creator. Any failure stops the run.
\set ON_ERROR_STOP on
\set QUIET on
insert into auth.users values ('aaaaaaaa-0000-0000-0000-000000000001'),('bbbbbbbb-0000-0000-0000-000000000002'),('cccccccc-0000-0000-0000-000000000003'),('dddddddd-0000-0000-0000-000000000004');
create schema t; grant usage on schema t to anon, authenticated, service_role;
create function t.ok(c boolean, what text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok  %', what; end $$;
-- Runs a statement that must be refused, with this text in the reason.
create function t.refused(q text, why text, what text) returns void language plpgsql as $$
begin begin execute q; exception when others then if sqlerrm like '%' || why || '%' then raise notice 'ok  %', what; return; end if; raise exception 'FAILED: % (other reason: %)', what, sqlerrm; end; raise exception 'FAILED: % (it was allowed)', what; end $$;
create function t.n(q text) returns bigint language plpgsql as $$ declare c bigint; begin execute q; get diagnostics c = row_count; return c; end $$;
grant execute on all functions in schema t to anon, authenticated, service_role;
create function t.places() returns jsonb language sql as $$ select jsonb_agg(jsonb_build_object('id', 'p' || i, 'name', 'Secret ' || i, 'lat', 48.85 + i * 0.001, 'lng', 2.35, 'category', 'eat', 'note', 'tip ' || i,
  'visited', true, 'free', i = 1, 'photos', jsonb_build_array('media:aaaaaaaa-0000-0000-0000-000000000001/p' || i || '.jpg'))) from generate_series(1, 5) i $$;
grant execute on function t.places() to authenticated;

\echo == A: the creator
set role authenticated; set request.uid = 'aaaaaaaa-0000-0000-0000-000000000001';
select t.refused($$select public.save_map('map1','Paris','{}',0)$$, 'terms_needed', 'nothing is saved before agreeing to the terms');
select t.refused($$insert into public.stores (user_id,name) values (auth.uid(),'Maya')$$, 'row-level security', 'no store before agreeing to the terms');
select t.refused($$select public.accept_terms('old')$$, 'terms_changed', 'only the current terms can be agreed to');
select t.refused($$insert into public.terms_acceptances values (auth.uid(),'x','2020-01-01')$$, 'permission denied', 'agreement time can''t be faked');
select public.accept_terms(public.current_terms());
select t.ok((public.save_map('map1','Paris','{"places":[]}',0)->>'rev')::int = 1, 'a new map is saved');
select t.ok((public.save_map('map1','Paris',jsonb_build_object('places',t.places(),'listing','{"price":19,"currency":"EUR","description":"Hi","previewCount":1}'::jsonb,'trips','[{"name":"private trip"}]'::jsonb),1)->>'rev')::int = 2, 'an edit is saved');
select t.ok(public.save_map('map1','Old','{"places":[]}',1)->>'ok' = 'false', 'an older copy from another device can''t overwrite');
select t.ok((select name from public.maps) = 'Paris', 'the newer copy is still there');
select t.ok((select count(*) from public.map_history) = 1, 'an earlier copy is kept');
select t.refused($$update public.maps set doc='{}'$$, 'permission denied', 'maps change only through save_map');
select t.refused($$select public.save_map('big','x',jsonb_build_object('a',repeat('x',3000001)),0)$$, 'map_too_big', 'huge maps are refused');
select t.refused($$select public.publish_map('map1')$$, 'store_needed', 'publishing needs a store');
select t.refused($$insert into public.stores (user_id,name,handle) values (auth.uid(),'M','admin')$$, 'check constraint', 'reserved addresses are refused');
insert into public.stores (user_id,name,handle) values (auth.uid(),'Maya','maya');
select t.ok(public.publish_map('map1')->'files' = '["aaaaaaaa-0000-0000-0000-000000000001/p1.jpg"]', 'publishing lists only the open place''s photo as public');
insert into storage.objects (bucket_id,name) values ('media','aaaaaaaa-0000-0000-0000-000000000001/p2.jpg'),('media','aaaaaaaa-0000-0000-0000-000000000001/private.jpg');
select t.refused($$insert into public.map_access values ((select id from public.listings),'bbbbbbbb-0000-0000-0000-000000000002','gift')$$, 'permission denied', 'the app can''t hand out access');
select t.refused($$select salt from public.listing_content$$, 'permission denied', 'the value that hides locked pins can''t be read');
select t.refused($$select public.public_map((select id from public.listings))$$, 'permission denied', 'public pages come only from the server');

\echo == Visitor: what the public page gets
reset role; create table t.l as select id from public.listings; grant select on t.l to anon, authenticated, service_role;
set role service_role; set request.uid = '';
create temp table pub as select public.public_map((select id from t.l)) d;
select t.ok((select d->'places' from pub) @> '[{"name":"Secret 1"}]' and (select jsonb_array_length(d->'places') from pub) = 1, 'the open place is shown');
select t.ok((select d::text !~ 'Secret [2-5]|tip [2-5]|p[2-5]\.jpg|private trip|"p[2-5]"|visited' from pub), 'locked names, notes, photos and ids are not in the answer');
select t.ok((select jsonb_array_length(d->'locked') = 4 and d->'placeCount' = '5' from pub), 'the locked places are counted');
select t.ok((select bool_and((select array_agg(k order by k) from jsonb_object_keys(x) k) = array['id','lat','lng','locked']) from pub, jsonb_array_elements(d->'locked') x), 'a locked pin has only a rough spot');
select t.ok((select min(sqrt((((x->>'lat')::float8 - (p->>'lat')::float8) * 111320) ^ 2 + (((x->>'lng')::float8 - (p->>'lng')::float8) * 111320 * cos(radians(48.85))) ^ 2)) > 0
  from pub, jsonb_array_elements(d->'locked') x, jsonb_array_elements(t.places()) p), 'no locked pin sits on a real spot');
select t.ok(public.public_store('Maya')->'maps'->0->>'title' = 'Paris', 'the store lists the map');
select t.ok(public.public_store('maya')::text !~ 'aaaaaaaa-0000-0000-0000-000000000001"', 'the store does not show the account id as a field');
set role anon;
select t.refused(q, 'permission denied', 'a stranger can''t read: ' || q) from unnest(array['select * from public.maps','select * from public.listings','select * from public.listing_content','select * from public.stores','select * from public.map_access','select * from public.terms_acceptances','select * from public.api_hits','select public.public_store(''maya'')','select public.hit_limit(''a'',''b'',1,1)']) q;
select t.ok((select count(*) from storage.objects) = 0, 'a stranger sees no files');

\echo == B: before and after getting the map
set role authenticated; set request.uid = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.accept_terms(public.current_terms());
select t.ok((select count(*) from public.maps) + (select count(*) from public.map_history) + (select count(*) from public.listings) + (select count(listing_id) from public.listing_content) + (select count(*) from public.stores) + (select count(*) from storage.objects) = 0, 'another account sees nothing of the creator''s');
select t.refused($$select public.claim_free_map((select id from t.l))$$, 'not_free', 'a paid map can''t be taken for free');
select t.refused($$insert into public.buyer_data values ((select id from t.l), auth.uid())$$, 'row-level security', 'no notes on a map they don''t have');
reset role; insert into public.map_access values ((select id from t.l),'bbbbbbbb-0000-0000-0000-000000000002','purchase');
select t.ok(public.has_buyers('aaaaaaaa-0000-0000-0000-000000000001') and not public.has_buyers('cccccccc-0000-0000-0000-000000000003'), 'an account with buyers is recognized');
set role authenticated; set request.uid = 'bbbbbbbb-0000-0000-0000-000000000002';
select t.refused($$select public.has_buyers(auth.uid())$$, 'permission denied', 'and only the server may ask');
select t.ok((select jsonb_array_length(doc->'places') from public.listing_content) = 5, 'a buyer gets all places');
select t.ok((select doc::text !~ 'visited|private trip' from public.listing_content), 'but not the creator''s private marks or trips');
select t.ok((select array_agg(name) from storage.objects) = array['aaaaaaaa-0000-0000-0000-000000000001/p2.jpg'], 'a buyer opens the map''s photos and no others');
select t.refused($$update public.listing_content set doc='{}'$$, 'permission denied', 'a buyer can''t edit the map');
select t.refused($$update public.listings set price=0$$, 'permission denied', 'a buyer can''t change the price');
select t.refused($$insert into storage.objects (bucket_id,name) values ('media','aaaaaaaa-0000-0000-0000-000000000001/x.jpg')$$, 'row-level security', 'nobody can put files in another account');
select t.ok(t.n($$delete from storage.objects where name like 'aaaaaaaa%'$$) = 0, 'nor delete them');
insert into public.buyer_data (listing_id,user_id,doc) values ((select id from t.l), auth.uid(), '{"notes":{"p1":"mine"}}');
select t.ok((select count(*) from public.maps) = 0, 'the creator''s working copy stays hidden from buyers');
select t.ok((public.save_map('map1','Mine','{"places":[]}',0)->>'rev')::int = 1, 'the same map id in another account is a separate map');

\echo == A again: drafts stay private until published
set request.uid = 'aaaaaaaa-0000-0000-0000-000000000001';
select t.ok((select count(*) from public.buyer_data) = 0, 'the creator can''t read buyers'' notes');
select t.ok((select name from public.maps) = 'Paris', 'and the other account didn''t touch the map');
select public.save_map('map1','Paris 2',(select jsonb_set(doc,'{places,1,name}','"Draft name"') from public.maps),2);
set request.uid = 'bbbbbbbb-0000-0000-0000-000000000002';
select t.ok((select doc::text !~ 'Draft name' from public.listing_content), 'buyers don''t see edits before Publish update');
set request.uid = 'aaaaaaaa-0000-0000-0000-000000000001';
select t.ok((public.publish_map('map1','New name')->>'version')::int = 2, 'publish update makes version 2');
reset role;
select t.ok((select d->'locked' from pub) = (public.public_map((select id from t.l))->'locked'), 'locked pins don''t move between versions, so the real spot can''t be averaged out');
set role authenticated; set request.uid = 'bbbbbbbb-0000-0000-0000-000000000002';
select t.ok((select doc::text ~ 'Draft name' from public.listing_content) and (select whats_new from public.listings) = 'New name', 'buyers see it after');
select t.ok((select doc->'notes'->>'p1' from public.buyer_data) = 'mine', 'and keep their notes');

\echo == C: another creator trying tricks
set request.uid = 'cccccccc-0000-0000-0000-000000000003';
select public.accept_terms(public.current_terms());
select t.refused($$insert into public.stores (user_id,name,handle) values (auth.uid(),'Fake','maya')$$, 'duplicate key', 'a store address is taken once');
insert into public.stores (user_id,name,handle) values (auth.uid(),'Cara','cara');
select t.refused($$insert into public.stores (user_id,name) values ('dddddddd-0000-0000-0000-000000000004','X')$$, 'row-level security', 'no store in someone else''s name');
select t.refused($$update public.stores set avatar='aaaaaaaa-0000-0000-0000-000000000001/private.jpg'$$, 'check constraint', 'no using someone else''s photo as an avatar');
select public.save_map('trick','Trick',jsonb_build_object('listing','{"price":5,"currency":"EUR"}'::jsonb,'places',(select jsonb_agg(p || '{"free":false,"photos":["media:aaaaaaaa-0000-0000-0000-000000000001/private.jpg"]}') from jsonb_array_elements(t.places()) p)),0);
select public.publish_map('trick');
reset role; insert into public.map_access select id,'dddddddd-0000-0000-0000-000000000004','gift' from public.listings where map_id='trick';
set role authenticated; set request.uid = 'dddddddd-0000-0000-0000-000000000004';
select t.ok((select count(*) from storage.objects) = 0, 'a map that names another account''s photo doesn''t open it');
set request.uid = 'cccccccc-0000-0000-0000-000000000003';
select public.save_map('trick','Trick',(select jsonb_set(doc,'{listing,price}','0') from public.maps),1);
select t.refused($$select public.publish_map('trick')$$, 'not_your_file', 'nor publish it');

\echo == Taking a map off sale, revoking, deleting
set request.uid = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.delete_map('map1');
reset role;
select t.ok(public.public_map((select id from t.l)) is null and public.public_store('maya') is null, 'a deleted map leaves the store');
set role authenticated; set request.uid = 'bbbbbbbb-0000-0000-0000-000000000002';
select t.ok((select count(listing_id) from public.listing_content) = 1, 'people who bought it still have it');
reset role; update public.map_access set revoked_at = now() where user_id='bbbbbbbb-0000-0000-0000-000000000002';
set role authenticated;
select t.ok((select count(listing_id) from public.listing_content) + (select count(*) from storage.objects) = 0, 'after a refund the map and its photos close');
reset role;
select t.ok(public.hit_limit('ai','ip',2,3600) and public.hit_limit('ai','ip',2,3600) and not public.hit_limit('ai','ip',2,3600), 'the usage limit stops the third try');
delete from auth.users where id='bbbbbbbb-0000-0000-0000-000000000002';
select t.ok((select count(*) from public.maps where owner='bbbbbbbb-0000-0000-0000-000000000002') + (select count(*) from public.terms_acceptances where user_id='bbbbbbbb-0000-0000-0000-000000000002') = 0, 'deleting an account removes its data');
\echo ALL PASSED
