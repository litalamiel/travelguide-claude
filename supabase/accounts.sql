-- Travel Maps: accounts, saved maps, stores and who may see what.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
--
-- The rules live here, not in the app: a changed or fake app still can't read or edit someone else's work.
--   * People read and change only their own maps, and only after agreeing to the terms.
--   * Publishing makes a frozen copy. The public part has the open places; locked places are only a rough spot.
--   * The full copy is readable by the creator and by people who have access to it. Nobody can edit it.
--   * Access is given by the server (after a payment) or by claim_free_map. The app can't write it.

-- ───────────── Tables ─────────────
create table if not exists public.terms_acceptances (
  user_id     uuid not null references auth.users(id) on delete cascade,
  version     text not null,
  accepted_at timestamptz not null default now(),
  primary key (user_id, version)
);

-- Small per-person settings (traveler or creator side, whether a store was opened).
create table if not exists public.profiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  settings   jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) < 20000),
  updated_at timestamptz not null default now()
);

create table if not exists public.stores (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  handle     text unique check (handle ~ '^[a-z0-9](-?[a-z0-9]){1,29}$' and handle not in
    ('api','app','assets','photos','store','stores','map','maps','admin','login','logout','signup','account','settings','terms','privacy','help','support','about','index','www','welcome')),
  name       text not null default '' check (char_length(name) <= 80),
  bio        text not null default '' check (char_length(bio) <= 200),
  instagram  text not null default '' check (char_length(instagram) <= 120),
  avatar     text check (char_length(avatar) <= 300 and avatar like user_id::text || '/%'),
  updated_at timestamptz not null default now()
);

create table if not exists public.maps (
  owner      uuid not null references auth.users(id) on delete cascade,
  id         text not null check (id ~ '^[A-Za-z0-9_-]{4,40}$'),
  name       text not null default '' check (char_length(name) <= 200),
  doc        jsonb not null check (jsonb_typeof(doc) = 'object'),
  rev        integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (owner, id)
);

-- An older copy of a map, at most one an hour, in case something goes wrong. Never cleaned up by itself.
create table if not exists public.map_history (
  owner    uuid not null,
  map_id   text not null,
  rev      integer not null,
  doc      jsonb not null,
  saved_at timestamptz not null default now(),
  primary key (owner, map_id, rev),
  foreign key (owner, map_id) references public.maps(owner, id) on delete cascade
);

create table if not exists public.listings (
  id           uuid primary key default gen_random_uuid(),
  owner        uuid not null references auth.users(id) on delete cascade,
  map_id       text not null,
  live         boolean not null default true,
  version      integer not null default 1,
  title        text not null,
  price        numeric(10,2) not null check (price >= 0 and price <= 10000),
  currency     text not null check (currency in ('USD','EUR','GBP','ILS')),
  public       jsonb not null,
  whats_new    text not null default '',
  published_at timestamptz not null default now(),
  unique (owner, map_id)
);

-- The readable end of a map's address: mytravelmaps.app/<store>/<slug>. A map that gets a new name gets a new address,
-- and every address it had before keeps opening it.
alter table public.listings add column if not exists slug text;
alter table public.listings add column if not exists own_slug boolean not null default false;
create table if not exists public.listing_slugs (
  owner      uuid not null references auth.users(id) on delete cascade,
  slug       text not null,
  listing_id uuid not null references public.listings(id) on delete cascade,
  primary key (owner, slug)
);
create index if not exists listing_slugs_listing on public.listing_slugs (listing_id);

create table if not exists public.listing_content (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  doc        jsonb not null,
  media      text[] not null default '{}',
  -- Moves locked pins by a fixed amount nobody can work out. Never readable from the app.
  salt       text not null default encode(extensions.gen_random_bytes(16), 'hex')
);
create index if not exists listing_content_media on public.listing_content using gin (media);

create table if not exists public.map_access (
  listing_id uuid not null references public.listings(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  source     text not null check (source in ('purchase','free','gift')),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (listing_id, user_id)
);
create index if not exists map_access_user on public.map_access (user_id);

-- A buyer's own notes, visited marks and itineraries on a map they got. The creator can't see them.
create table if not exists public.buyer_data (
  listing_id uuid not null references public.listings(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  doc        jsonb not null default '{}'::jsonb check (jsonb_typeof(doc) = 'object' and pg_column_size(doc) < 1000000),
  updated_at timestamptz not null default now(),
  primary key (listing_id, user_id)
);

create table if not exists public.api_hits (
  bucket text not null, who text not null, starts timestamptz not null, n integer not null default 1,
  primary key (bucket, who, starts)
);

-- ───────────── Small helpers ─────────────
-- Change this together with TERMS_VERSION in src/cloud.ts when the terms change.
create or replace function public.current_terms() returns text language sql immutable set search_path = '' as $$ select '2026-12-27' $$;

create or replace function public.has_access(p_listing uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.map_access a where a.listing_id = p_listing and a.user_id = auth.uid() and a.revoked_at is null)
$$;

create or replace function public.agreed() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.terms_acceptances t where t.user_id = auth.uid() and t.version = public.current_terms())
$$;

-- A buyer may open a photo or video only if it belongs to a published copy they have access to.
create or replace function public.can_read_media(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.listing_content c join public.map_access a on a.listing_id = c.listing_id
    where c.media @> array[p_name] and a.user_id = auth.uid() and a.revoked_at is null)
$$;

create or replace function public.media_room() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((o.metadata->>'size')::bigint), 0) < 500 * 1024 * 1024
  from storage.objects o where o.bucket_id in ('media','public-media') and (storage.foldername(o.name))[1] = auth.uid()::text
$$;

-- ───────────── What people can do ─────────────
create or replace function public.accept_terms(p_version text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'login_needed'; end if;
  if p_version is distinct from public.current_terms() then raise exception 'terms_changed'; end if;
  insert into public.terms_acceptances (user_id, version) values (auth.uid(), p_version) on conflict do nothing;
end $$;

-- Saves a map. p_base is the revision this edit started from (0 for a new map).
-- If another device saved in between, nothing is written and the newer copy comes back.
create or replace function public.save_map(p_id text, p_name text, p_doc jsonb, p_base integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); cur public.maps; 
begin
  if me is null then raise exception 'login_needed'; end if;
  if not public.agreed() then raise exception 'terms_needed'; end if;
  if octet_length(p_doc::text) > 3000000 then raise exception 'map_too_big'; end if;
  select * into cur from public.maps where owner = me and id = p_id for update;
  if not found then
    if (select count(*) from public.maps where owner = me and deleted_at is null) >= 300 then raise exception 'too_many_maps'; end if;
    insert into public.maps (owner, id, name, doc) values (me, p_id, left(p_name, 200), p_doc) on conflict do nothing;
    if found then return jsonb_build_object('ok', true, 'rev', 1); end if;
    select * into cur from public.maps where owner = me and id = p_id for update;
  end if;
  if cur.rev <> p_base then
    return jsonb_build_object('ok', false, 'rev', cur.rev, 'doc', cur.doc, 'deleted', cur.deleted_at is not null);
  end if;
  if not exists (select 1 from public.map_history h where h.owner = me and h.map_id = p_id and h.saved_at > now() - interval '1 hour') then
    insert into public.map_history (owner, map_id, rev, doc) values (me, p_id, cur.rev, cur.doc) on conflict do nothing;
  end if;
  update public.maps set name = left(p_name, 200), doc = p_doc, rev = cur.rev + 1, updated_at = now(), deleted_at = null where owner = me and id = p_id;
  return jsonb_build_object('ok', true, 'rev', cur.rev + 1);
end $$;

-- Marks a map as deleted and keeps it, so it can be brought back. Nothing here ever removes a map by itself.
-- A deleted map also leaves the store; people who have it keep it.
create or replace function public.delete_map(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'login_needed'; end if;
  update public.maps set deleted_at = now(), rev = rev + 1 where owner = auth.uid() and id = p_id and deleted_at is null;
  update public.listings set live = false where owner = auth.uid() and map_id = p_id;
end $$;

-- The fields a buyer gets. Visited marks and the creator's bucket list stay private.
create or replace function public.shared_place(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(p) e
  where e.key in ('id','name','lat','lng','category','address','placeId','googleAt','note','mustSee','ifTime','kids','source','photos','stories','reelUrl','reel','free')
$$;

-- A locked place: no name, no category, no id, and a spot 400 to 900 m from the real one.
create or replace function public.locked_place(p jsonb, p_salt text) returns jsonb
language sql immutable set search_path = '' as $$
  with h as (select md5(p_salt || (p->>'id')) as x),
  v as (select x, (('x' || substr(x, 1, 7))::bit(28)::int / 268435456.0) * 2 * pi() as turn,
               400 + 500 * (('x' || substr(x, 8, 7))::bit(28)::int / 268435456.0) as dist from h)
  select jsonb_build_object('id', 'locked-' || substr(x, 15, 12), 'locked', true,
    'lat', round(((p->>'lat')::numeric + (dist * sin(turn) / 111320)::numeric), 4),
    'lng', round(((p->>'lng')::numeric + (dist * cos(turn) / (111320 * greatest(0.1, cos(radians((p->>'lat')::float8)))))::numeric), 4))
  from v
$$;

-- Every file name ("media:<user>/<file>") used anywhere in a piece of a map.
create or replace function public.media_in(p jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct substr(v #>> '{}', 7)), '{}') from jsonb_path_query(p, 'strict $.** ? (@.type() == "string" && @ starts with "media:")') v
$$;

-- Publishes the saved map, or publishes an update. Returns the listing and the files the public page needs.
create or replace function public.publish_map(p_id text, p_whats_new text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); m public.maps; l jsonb; full_doc jsonb; pub jsonb; places jsonb; open_ids text[]; lid uuid; v int; s text; amount numeric; cover jsonb;
begin
  if me is null then raise exception 'login_needed'; end if;
  if not public.agreed() then raise exception 'terms_needed'; end if;
  if not exists (select 1 from public.stores where user_id = me and handle is not null and name <> '') then raise exception 'store_needed'; end if;
  select * into m from public.maps where owner = me and id = p_id and deleted_at is null for update;
  if not found then raise exception 'map_not_found'; end if;
  l := m.doc->'listing'; places := m.doc->'places';
  if l is null or jsonb_typeof(l) <> 'object' then raise exception 'price_needed'; end if;
  if jsonb_typeof(places) is distinct from 'array' or jsonb_array_length(places) < 3 then raise exception 'three_places_needed'; end if;
  amount := round((l->>'price')::numeric, 2);
  if amount is null then raise exception 'price_needed'; end if;

  -- Free maps are fully open. Otherwise the places the creator picked, or the first few on older maps.
  select coalesce(array_agg(p->>'id'), '{}') into open_ids from jsonb_array_elements(places) p where amount = 0 or p->'free' = 'true'::jsonb;
  if cardinality(open_ids) = 0 then
    select coalesce(array_agg(p->>'id'), '{}') into open_ids from jsonb_array_elements(places) with ordinality t(p, n) where n <= coalesce((l->>'previewCount')::numeric, 0);
  end if;

  select jsonb_build_object('name', m.name, 'places', jsonb_agg(public.shared_place(p) order by n)) into full_doc from jsonb_array_elements(places) with ordinality t(p, n);

  insert into public.listings as x (owner, map_id, title, price, currency, public) values (me, p_id, m.name, amount, coalesce(l->>'currency', 'EUR'), '{}')
    on conflict (owner, map_id) do update set version = x.version + 1 returning x.id, x.version into lid, v;
  -- Only the creator's own files count, so a map can't be used to open somebody else's photos.
  insert into public.listing_content as c (listing_id, doc, media)
    values (lid, full_doc, (select coalesce(array_agg(f), '{}') from unnest(public.media_in(full_doc)) f where f like me::text || '/%'))
    on conflict (listing_id) do update set doc = excluded.doc, media = excluded.media returning c.salt into s;

  -- The cover is the one the creator chose, or a photo of an open place. Never a locked place's photo.
  cover := coalesce(l->'cover', (select p#>'{photos,0}' from jsonb_array_elements(places) with ordinality t(p, n) where p->>'id' = any(open_ids) and p#>'{photos,0}' is not null order by n limit 1));
  pub := jsonb_strip_nulls(jsonb_build_object(
    'description', l->'description', 'about', l->'about', 'inside', l->'inside', 'discount', l->'discount', 'cover', cover,
    'placeCount', jsonb_array_length(places),
    'storyCount', (select coalesce(sum(jsonb_array_length(p->'stories')), 0) from jsonb_array_elements(places) p where jsonb_typeof(p->'stories') = 'array'),
    'counts', (select jsonb_object_agg(c, k) from (select p->>'category' c, count(*) k from jsonb_array_elements(places) p where p->>'category' is not null group by 1) q),
    'places', (select jsonb_agg(public.shared_place(p) order by n) from jsonb_array_elements(places) with ordinality t(p, n) where p->>'id' = any(open_ids)),
    -- Sorted by their new ids, so the order says nothing about the real list.
    'locked', (select jsonb_agg(q order by q->>'id') from (select public.locked_place(p, s) q from jsonb_array_elements(places) p where not (p->>'id' = any(open_ids))) z)));
  if pub::text like '%"data:%' then raise exception 'photos_not_uploaded'; end if;
  if exists (select 1 from unnest(public.media_in(pub)) f where f not like me::text || '/%') then raise exception 'not_your_file'; end if;

  update public.listings set live = true, title = m.name, price = amount, currency = coalesce(l->>'currency', 'EUR'), public = pub,
    whats_new = left(coalesce(p_whats_new, ''), 300), published_at = now() where id = lid;
  return jsonb_build_object('id', lid, 'version', v, 'files', to_jsonb(public.media_in(pub)));
end $$;

create or replace function public.unpublish_map(p_id text) returns void
language sql security definer set search_path = '' as $$
  update public.listings set live = false where owner = auth.uid() and map_id = p_id
$$;

create or replace function public.claim_free_map(p_listing uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'login_needed'; end if;
  if not public.agreed() then raise exception 'terms_needed'; end if;
  if not exists (select 1 from public.listings where id = p_listing and live and price = 0) then raise exception 'not_free'; end if;
  insert into public.map_access (listing_id, user_id, source) values (p_listing, auth.uid(), 'free') on conflict do nothing;
end $$;

-- ───────────── Public pages: asked for by the app's server, which keeps the answer for a minute ─────────────
-- "Café & Bars" becomes cafe-bars. Names in Hebrew and other scripts keep their own letters.
create or replace function public.map_slug(p_title text) returns text
language plpgsql immutable set search_path = '' as $$
declare plain text; own text;
begin
  plain := trim('-' from left(trim('-' from regexp_replace(lower(regexp_replace(normalize(p_title, NFD), U&'[\0300-\036F''\2019]', '', 'g')), '[^a-z0-9]+', '-', 'g')), 60));
  if length(regexp_replace(plain, '[^a-z]', '', 'g')) >= 3 then return plain; end if;
  -- Without vowel points, spaces, signs and emoji.
  own := regexp_replace(lower(normalize(p_title, NFC)), U&'[\0591-\05C7''"\05F3\05F4\2019]', '', 'g');
  own := trim('-' from left(trim('-' from regexp_replace(own, U&'[\0001-\002F\003A-\0040\005B-\0060\007B-\00BF\2000-\2BFF\3000-\3004\FE00-\FE0F\+01F000-\+01FAFF]+', '-', 'g')), 60));
  return coalesce(nullif(own, ''), 'map');
end $$;

create or replace function public.give_slug() returns trigger
language plpgsql security definer set search_path = '' as $$
declare base text := public.map_slug(new.title); s text; n int := 1;
begin
  if new.own_slug then return null; end if;
  if new.slug is not null and (new.slug = base or new.slug ~ ('^' || base || '-[0-9]+$')) then return null; end if;
  -- Two maps with the same name: the second becomes paris-2. A name this map had before gives its old address back.
  s := base;
  loop
    insert into public.listing_slugs (owner, slug, listing_id) values (new.owner, s, new.id) on conflict do nothing;
    exit when exists (select 1 from public.listing_slugs x where x.owner = new.owner and x.slug = s and x.listing_id = new.id);
    n := n + 1; s := base || '-' || n;
  end loop;
  update public.listings set slug = s where id = new.id;
  return null;
end $$;
create or replace trigger give_slug after insert or update of title on public.listings for each row execute function public.give_slug();
update public.listings set title = title where slug is null;

-- The creator writes the end of a map's address themselves. It then stays when the map gets a new name, and earlier addresses keep working.
create or replace function public.set_map_address(p_map text, p_slug text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); l public.listings; s text := public.map_slug(coalesce(p_slug, ''));
begin
  if me is null then raise exception 'login_needed'; end if;
  select * into l from public.listings where owner = me and map_id = p_map for update;
  if not found then raise exception 'map_not_found'; end if;
  -- Nothing readable was left of it.
  if s = 'map' and lower(btrim(p_slug)) is distinct from 'map' then raise exception 'address_empty'; end if;
  insert into public.listing_slugs (owner, slug, listing_id) values (me, s, l.id) on conflict do nothing;
  if not exists (select 1 from public.listing_slugs x where x.owner = me and x.slug = s and x.listing_id = l.id) then raise exception 'address_taken'; end if;
  if (select count(*) from public.listing_slugs x where x.listing_id = l.id) > 100 then raise exception 'too_many_addresses'; end if;
  update public.listings set slug = s, own_slug = true where id = l.id;
  return s;
end $$;

create or replace function public.find_map(p_handle text, p_slug text) returns uuid
language sql stable security definer set search_path = '' as $$
  select x.listing_id from public.stores s join public.listing_slugs x on x.owner = s.user_id where s.handle = lower(p_handle) and x.slug = lower(normalize(p_slug, NFC))
$$;

create or replace function public.public_store(p_handle text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('handle', s.handle, 'name', s.name, 'bio', s.bio, 'instagram', s.instagram, 'avatar', s.avatar,
    'maps', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'slug', l.slug, 'title', l.title, 'price', l.price, 'currency', l.currency,
        'description', l.public->'description', 'cover', l.public->'cover', 'discount', l.public->'discount', 'placeCount', l.public->'placeCount') order by l.published_at desc)
      from public.listings l where l.owner = s.user_id and l.live), '[]'::jsonb))
  from public.stores s where s.handle = lower(p_handle) and s.name <> ''
    and exists (select 1 from public.listings l where l.owner = s.user_id and l.live)
$$;

create or replace function public.public_map(p_listing uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select l.public || jsonb_build_object('id', l.id, 'slug', l.slug, 'title', l.title, 'price', l.price, 'currency', l.currency, 'version', l.version, 'publishedAt', l.published_at,
    'store', jsonb_build_object('handle', s.handle, 'name', s.name, 'avatar', s.avatar))
  from public.listings l join public.stores s on s.user_id = l.owner where l.id = p_listing and l.live
$$;

-- Have people paid for this creator's maps? Asked before an account is deleted.
create or replace function public.has_buyers(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.map_access a join public.listings l on l.id = a.listing_id
    where l.owner = p_owner and a.source = 'purchase' and a.revoked_at is null)
$$;

-- True while under the limit. Used by the server for the features that cost money.
create or replace function public.hit_limit(p_bucket text, p_who text, p_max integer, p_seconds integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_seconds) * p_seconds); c integer;
begin
  insert into public.api_hits as h (bucket, who, starts) values (p_bucket, p_who, w)
    on conflict (bucket, who, starts) do update set n = h.n + 1 returning n into c;
  if random() < 0.01 then delete from public.api_hits where starts < now() - interval '2 days'; end if;
  return c <= p_max;
end $$;

-- ───────────── Who may touch which table ─────────────
do $$ declare t text; begin
  foreach t in array array['terms_acceptances','profiles','stores','maps','map_history','listings','listing_slugs','listing_content','map_access','buyer_data','api_hits'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

grant select on public.terms_acceptances, public.maps, public.map_history, public.listings, public.map_access to authenticated;
grant select (listing_id, doc, media) on public.listing_content to authenticated;
grant select, insert, update on public.profiles, public.stores, public.buyer_data to authenticated;
grant delete on public.buyer_data to authenticated;

drop policy if exists own on public.terms_acceptances;
create policy own on public.terms_acceptances for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists own on public.profiles;
create policy own on public.profiles for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and (select public.agreed()));
drop policy if exists own on public.stores;
create policy own on public.stores for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and (select public.agreed()));
drop policy if exists own on public.maps;
create policy own on public.maps for select to authenticated using (owner = (select auth.uid()));
drop policy if exists own on public.map_history;
create policy own on public.map_history for select to authenticated using (owner = (select auth.uid()));
drop policy if exists own_or_access on public.listings;
create policy own_or_access on public.listings for select to authenticated using (owner = (select auth.uid()) or public.has_access(id));
drop policy if exists access on public.listing_content;
create policy access on public.listing_content for select to authenticated
  using (public.has_access(listing_id) or exists (select 1 from public.listings l where l.id = listing_id and l.owner = (select auth.uid())));
drop policy if exists own on public.map_access;
create policy own on public.map_access for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists own on public.buyer_data;
create policy own on public.buyer_data for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.has_access(listing_id));

-- Functions: closed to everyone, then opened one by one.
revoke execute on function public.current_terms(), public.has_access(uuid), public.agreed(), public.can_read_media(text), public.media_room(), public.accept_terms(text),
  public.save_map(text, text, jsonb, integer), public.delete_map(text), public.shared_place(jsonb), public.locked_place(jsonb, text), public.media_in(jsonb),
  public.publish_map(text, text), public.unpublish_map(text), public.claim_free_map(uuid), public.public_store(text), public.public_map(uuid),
  public.hit_limit(text, text, integer, integer), public.has_buyers(uuid), public.map_slug(text), public.give_slug(), public.find_map(text, text), public.set_map_address(text, text) from public, anon, authenticated;
grant execute on function public.current_terms(), public.has_access(uuid), public.agreed(), public.can_read_media(text), public.media_room(), public.accept_terms(text),
  public.save_map(text, text, jsonb, integer), public.delete_map(text), public.publish_map(text, text), public.unpublish_map(text), public.claim_free_map(uuid), public.set_map_address(text, text) to authenticated;
grant usage on schema public to authenticated, service_role;
grant execute on function public.public_store(text), public.public_map(uuid), public.find_map(text, text), public.hit_limit(text, text, integer, integer), public.has_buyers(uuid) to service_role;

-- ───────────── Photos and story videos ─────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('media', 'media', false, 52428800, array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm']),
  ('public-media', 'public-media', true, 52428800, array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists tm_read on storage.objects;
create policy tm_read on storage.objects for select to authenticated using (
  bucket_id in ('media','public-media') and ((storage.foldername(name))[1] = (select auth.uid())::text or (bucket_id = 'media' and public.can_read_media(name))));
drop policy if exists tm_add on storage.objects;
create policy tm_add on storage.objects for insert to authenticated with check (
  bucket_id in ('media','public-media') and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.agreed()) and (select public.media_room()));
drop policy if exists tm_remove on storage.objects;
create policy tm_remove on storage.objects for delete to authenticated using (
  bucket_id in ('media','public-media') and (storage.foldername(name))[1] = (select auth.uid())::text);
