# Buying maps

People buy maps one at a time. Creators pay no subscription. Travel Maps keeps 10% of each sale (`FEE_PERCENT` in `api/_lib/stripe.js`) and Stripe pays the rest to the creator. Until the Stripe keys are in Vercel, paid maps show no working Buy button and free maps work.

## Set it up

Keep the keys out of chats and out of this repository. They go only into Vercel.

1. In Stripe, stay in test mode first. Open **Connect** and complete the platform profile: a marketplace, where Stripe hosts the creators' sign-up and their Express dashboard, and Travel Maps is responsible for refunds and disputes.
2. In Stripe, open **Developers, Webhooks** and add an endpoint with the address `https://mytravelmaps.app/api/stripe-webhook`. Listen to events on your own account, and turn on:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `charge.refunded`
   - `charge.dispute.closed`
3. In Vercel, open the project's **Settings, Environment Variables** and add for Production, marked sensitive:
   - `STRIPE_SECRET_KEY`: the secret key from Stripe's **Developers, API keys** (`sk_test_…` first)
   - `STRIPE_WEBHOOK_SECRET`: the signing secret of the endpoint from step 2 (`whsec_…`)
4. Redeploy, so the site picks them up.
5. Put a paid map in your store, open its page, add `?test` to the address and buy it with the card `4242 4242 4242 4242`, any future date and any code. With a test key only the site's owner can buy, so visitors never see it.
6. When that works, activate the Stripe account, do steps 1 to 4 again in live mode (new keys and a new endpoint), and sell.

Before the first real sale: move Vercel from Hobby to Pro (Hobby is for non-commercial sites), put the business name, country, fees, refunds and taxes in the terms (`src/Legal.tsx`), and publish the Google login app.

## How it works

- `supabase/payments.sql`: payout accounts, orders, and the functions that open, pay and refund an order. Only the server can call those. `supabase/tests/payments.sql` tests them.
- `api/checkout.js`: opens a payment. The price always comes from the published map in the database, never from the browser.
- `api/stripe-webhook.js`: Stripe reports payments and refunds here. A full refund or a lost dispute closes the map for that buyer.
- `api/payouts.js`: a creator's Stripe sign-up and sales page.
- `src/Public.tsx`: a store (`/name`) and a map (`/map/id`) as visitors see them. `src/MyMaps.tsx`: made and bought maps. `src/GettingPaid.tsx`: the card in My store.

The site owner's own sales stay in the Travel Maps Stripe account, with no fee and no transfer. That is the `direct` flag in the `payouts` table.

## Good to know

- Stripe's card fees come out of the 10%. On a cheap map (under about $5) they can be more than the 10%.
- A US Stripe account can pay creators in the US, UK, most of the EU, Switzerland, Norway, Canada, Singapore and other listed countries (`api/payouts.js`). It can't pay creators in Israel.
