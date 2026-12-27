-- Travel Maps: buying maps with Stripe. Run after accounts.sql. Safe to run again.
--
--   * Only the server writes here, after Stripe confirms a payment. The app can't give itself a map.
--   * Card details never reach us: people pay on Stripe's own page.
--   * Test payments (Stripe's test mode) are kept apart from real ones by the "live" column.

-- Where a creator's share goes. direct = the owner of Travel Maps: their sales stay in the site's own Stripe account.
create table if not exists public.payouts (
  user_id    uuid not null references auth.users(id) on delete cascade,
  live       boolean not null,
  account    text unique,
  ready      boolean not null default false,
  direct     boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, live)
);

-- Kept for bookkeeping, also after an account or a map is gone.
create table if not exists public.orders (
  session    text primary key,
  payment    text,
  listing_id uuid references public.listings(id) on delete set null,
  buyer      uuid references auth.users(id) on delete set null,
  seller     uuid references auth.users(id) on delete set null,
  title      text not null,
  amount     integer not null check (amount > 0),
  fee        integer not null default 0,
  currency   text not null,
  live       boolean not null,
  status     text not null default 'open' check (status in ('open','paid','refunded')),
  created_at timestamptz not null default now(),
  paid_at    timestamptz
);
create index if not exists orders_payment on public.orders (payment);
create index if not exists orders_buyer on public.orders (buyer, listing_id);
create index if not exists orders_listing on public.orders (listing_id);
create index if not exists orders_seller on public.orders (seller);

-- The price people pay now, in cents. The same sum as finalPrice in src/Creator.tsx.
create or replace function public.price_now(l public.listings) returns integer
language sql stable set search_path = '' as $$
  select round(l.price * (100 - case
    when jsonb_typeof(l.public#>'{discount,percent}') = 'number'
      and (l.public#>>'{discount,endsAt}' is null or (l.public#>>'{discount,endsAt}')::timestamptz > now())
    then greatest(0, least(90, (l.public#>>'{discount,percent}')::numeric)) else 0 end))::integer
$$;

-- Can this map be bought: is there somewhere for the money to go?
create or replace function public.can_sell(p_listing uuid, p_live boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.listings l join public.payouts p on p.user_id = l.owner and p.live = p_live and (p.direct or p.ready)
    where l.id = p_listing and l.live and l.price > 0)
$$;

-- Everything the server needs to open the payment page.
create or replace function public.checkout_info(p_listing uuid, p_buyer uuid, p_live boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', l.title, 'description', coalesce(l.public->>'description', ''), 'amount', public.price_now(l), 'currency', lower(l.currency),
    'account', p.account, 'direct', coalesce(p.direct, false), 'ready', coalesce(p.ready or p.direct, false),
    'mine', l.owner = p_buyer,
    'has', exists (select 1 from public.map_access a where a.listing_id = l.id and a.user_id = p_buyer and a.revoked_at is null),
    'agreed', exists (select 1 from public.terms_acceptances t where t.user_id = p_buyer and t.version = public.current_terms()),
    'open', coalesce((select jsonb_agg(o.session) from public.orders o where o.buyer = p_buyer and o.listing_id = l.id and o.live = p_live
      and o.status = 'open' and o.created_at > now() - interval '1 day'), '[]'::jsonb))
  from public.listings l left join public.payouts p on p.user_id = l.owner and p.live = p_live
  where l.id = p_listing and l.live
$$;

create or replace function public.open_order(p_session text, p_listing uuid, p_buyer uuid, p_amount integer, p_fee integer, p_currency text, p_live boolean) returns void
language sql security definer set search_path = '' as $$
  insert into public.orders (session, listing_id, buyer, seller, title, amount, fee, currency, live)
  select p_session, l.id, p_buyer, l.owner, l.title, p_amount, p_fee, p_currency, p_live from public.listings l where l.id = p_listing
$$;

-- Stripe says it's paid: the buyer gets the map. Called more than once for the same payment, it does nothing new,
-- and it never brings back a refunded one. A test payment counts as a gift, so it isn't taken for a sale.
create or replace function public.pay_order(p_session text, p_payment text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where session = p_session for update;
  if not found then return null; end if;
  if o.status = 'refunded' then return null; end if;
  if o.status = 'open' then
    update public.orders set status = 'paid', payment = p_payment, paid_at = now() where session = p_session;
    if o.listing_id is not null and o.buyer is not null then
      insert into public.map_access as a (listing_id, user_id, source) values (o.listing_id, o.buyer, case when o.live then 'purchase' else 'gift' end)
        on conflict (listing_id, user_id) do update set revoked_at = null, source = excluded.source;
    end if;
  end if;
  return o.listing_id;
end $$;

-- All the money went back: the map closes, unless they paid for it another time too. Their notes are kept.
create or replace function public.refund_order(p_payment text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where payment = p_payment for update;
  if not found then return false; end if;
  update public.orders set status = 'refunded' where session = o.session;
  if not exists (select 1 from public.orders x where x.buyer = o.buyer and x.listing_id = o.listing_id and x.status = 'paid') then
    update public.map_access set revoked_at = now() where listing_id = o.listing_id and user_id = o.buyer and source in ('purchase','gift') and revoked_at is null;
  end if;
  return true;
end $$;

create or replace function public.get_payout(p_user uuid, p_live boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('account', p.account, 'ready', p.ready, 'direct', p.direct) from public.payouts p where p.user_id = p_user and p.live = p_live
$$;

-- An account that is already there is never replaced, so two clicks can't make two.
create or replace function public.set_payout(p_user uuid, p_live boolean, p_account text, p_ready boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.payouts as p (user_id, live, account, ready) values (p_user, p_live, p_account, p_ready)
    on conflict (user_id, live) do update set account = coalesce(p.account, excluded.account),
      ready = case when p.account is null or p.account = excluded.account then excluded.ready else p.ready end, updated_at = now();
  return public.get_payout(p_user, p_live);
end $$;

-- The creator's published maps, and whether the map changed since buyers last got it.
create or replace function public.my_listings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'slug', l.slug, 'map', l.map_id, 'live', l.live, 'version', l.version, 'changed', m.deleted_at is null and (
      c.doc is distinct from jsonb_build_object('name', m.name, 'places', (select jsonb_agg(public.shared_place(p) order by n) from jsonb_array_elements(m.doc->'places') with ordinality t(p, n)))
      or l.price is distinct from round((m.doc#>>'{listing,price}')::numeric, 2)
      or l.currency is distinct from coalesce(m.doc#>>'{listing,currency}', 'EUR')
      or exists (select 1 from unnest(array['description','about','inside','discount']) k where l.public->k is distinct from jsonb_strip_nulls(m.doc->'listing')->k)
      or (m.doc#>'{listing,cover}' is not null and l.public->'cover' is distinct from m.doc#>'{listing,cover}')))), '[]'::jsonb)
  from public.listings l join public.listing_content c on c.listing_id = l.id join public.maps m on m.owner = l.owner and m.id = l.map_id
  where l.owner = auth.uid()
$$;

-- The maps this person got, with the creator's name. The full places come from listing_content, which checks access itself.
create or replace function public.my_got_maps() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'version', l.version, 'by', coalesce(nullif(s.name, ''), 'Creator'), 'avatar', s.avatar) order by a.granted_at), '[]'::jsonb)
  from public.map_access a join public.listings l on l.id = a.listing_id left join public.stores s on s.user_id = l.owner
  where a.user_id = auth.uid() and a.revoked_at is null
$$;

-- What this creator sold, for the My sales page. Real money only, without refunded sales. Amounts are in cents.
-- One entry per currency, the one with the most sales first. Months are the creator's own, in their time zone.
create or replace function public.my_sales(p_tz text default 'UTC') returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (
    select o.listing_id, o.title, o.amount, o.fee, upper(o.currency) cur, o.paid_at, to_char(o.paid_at at time zone p_tz, 'YYYY-MM') m
    from public.orders o where o.seller = auth.uid() and o.live and o.status = 'paid')
  select jsonb_build_object(
    'direct', exists (select 1 from public.payouts p where p.user_id = auth.uid() and p.live and p.direct),
    'sales', coalesce((select jsonb_agg(jsonb_build_object('currency', c.cur, 'sold', c.n, 'paid', c.paid, 'earned', c.paid - c.fee,
      'months', (select jsonb_agg(jsonb_build_object('month', x.m, 'sold', x.n, 'paid', x.a) order by x.m) from (select m, count(*) n, sum(amount) a from s where s.cur = c.cur group by m) x),
      -- A map is counted under the name it has now. A sale whose map is gone keeps the name it was sold under.
      'maps', (select jsonb_agg(jsonb_build_object('map', x.map_id, 'title', x.title, 'sold', x.n, 'paid', x.a) order by x.a desc, x.title) from (
        select l.map_id, coalesce(l.title, s.title) title, count(*) n, sum(s.amount) a from s left join public.listings l on l.id = s.listing_id where s.cur = c.cur group by l.id, l.map_id, coalesce(l.title, s.title)) x),
      'latest', (select jsonb_agg(jsonb_build_object('at', x.paid_at, 'title', x.title, 'paid', x.amount) order by x.paid_at desc) from (
        select s.paid_at, coalesce(l.title, s.title) title, s.amount from s left join public.listings l on l.id = s.listing_id where s.cur = c.cur order by s.paid_at desc limit 8) x)
      ) order by c.n desc, c.cur) from (select cur, count(*) n, sum(amount) paid, sum(fee) fee from s group by cur) c), '[]'::jsonb))
$$;

alter table public.payouts enable row level security;
alter table public.orders enable row level security;
revoke all on public.payouts, public.orders from anon, authenticated;

revoke execute on function public.price_now(public.listings), public.can_sell(uuid, boolean), public.checkout_info(uuid, uuid, boolean),
  public.open_order(text, uuid, uuid, integer, integer, text, boolean), public.pay_order(text, text), public.refund_order(text),
  public.get_payout(uuid, boolean), public.set_payout(uuid, boolean, text, boolean), public.my_listings(), public.my_got_maps(), public.my_sales(text) from public, anon, authenticated;
grant execute on function public.can_sell(uuid, boolean), public.checkout_info(uuid, uuid, boolean),
  public.open_order(text, uuid, uuid, integer, integer, text, boolean), public.pay_order(text, text), public.refund_order(text),
  public.get_payout(uuid, boolean), public.set_payout(uuid, boolean, text, boolean) to service_role;
grant execute on function public.my_listings(), public.my_got_maps(), public.my_sales(text) to authenticated;
