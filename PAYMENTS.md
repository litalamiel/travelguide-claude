# Buying maps

People buy maps one at a time. Creators pay no subscription. Travel Maps keeps 10% of each sale (`FEE_PERCENT` in `api/_lib/stripe.js`) and Stripe pays the rest to the creator. Without the Stripe keys in Vercel, only free maps can be had.

## Set it up (done Dec 27 2026)

Keep the keys out of chats and out of this repository. They go only into Vercel.

1. In Stripe, in live mode, open **Developers, Webhooks** and add an endpoint with the address `https://mytravelmaps.app/api/stripe-webhook`. Listen to events on your own account, and turn on:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `charge.refunded`
   - `charge.dispute.closed`
2. In Vercel, open the project's **Settings, Environment Variables** and add for Production, marked sensitive, `STRIPE_WEBHOOK_SECRET`: the signing secret of that endpoint (`whsec_…`).
3. Get ready for real sales: move Vercel from Hobby to Pro (Hobby is for non-commercial sites), and put the business name, country, fees, refunds and taxes in the terms (`src/Legal.tsx`).
4. Last, add `STRIPE_SECRET_KEY` in the same place: the live secret key from **Developers, API keys** (`sk_live_…`). Redeploy. **This opens buying to everyone.** The Stripe account must be activated first.

That is enough to sell the site owner's own maps. Creators can press Buy on their own map to see the payment page. Don't pay there: Stripe doesn't allow testing with real cards, so the first purchase should come from a real buyer.

### Other creators

Before other creators can be paid, open **Connect** in Stripe and complete the platform profile: a marketplace, where Stripe hosts the creators' sign-up and their Express dashboard, and Travel Maps is responsible for refunds and disputes. Until then "Set up with Stripe" tells them that getting paid isn't open yet, and their paid maps show "Buying isn't open yet". Their free maps work.

### Trying it with pretend money

Do the same steps in a Stripe sandbox, with its own endpoint and keys (`sk_test_…`). Then add `?test` to your map's address and buy it with the card `4242 4242 4242 4242`, any future date and any code. With a test key only the site's owner can buy.

## How it works

- `supabase/payments.sql`: payout accounts, orders, and the functions that open, pay and refund an order. Only the server can call those. `supabase/tests/payments.sql` tests them.
- `api/checkout.js`: opens a payment. The price always comes from the published map in the database, never from the browser.
- `api/stripe-webhook.js`: Stripe reports payments and refunds here. A full refund or a lost dispute closes the map for that buyer.
- `api/payouts.js`: a creator's Stripe sign-up and sales page.
- `src/Public.tsx`: a store (`/name`) and a map (`/name/map-name`) as visitors see them. A map that gets a new name gets a new address, and its old ones, `/map/id` too, keep working (`map_slug` and `give_slug` in `supabase/accounts.sql`). `src/MyMaps.tsx`: made and bought maps. `src/GettingPaid.tsx`: the card in My store. `src/Sales.tsx`: My sales, from `my_sales` in the SQL (real payments only, without refunds).

The site owner's own sales stay in the Travel Maps Stripe account, with no fee and no transfer. That is the `direct` flag in the `payouts` table.

## Good to know

- Stripe's card fees come out of the 10%. On a cheap map (under about $5) they can be more than the 10%.
- A US Stripe account can pay creators in the US, UK, most of the EU, Switzerland, Norway, Canada, Singapore and other listed countries (`api/payouts.js`). It can't pay creators in Israel.
