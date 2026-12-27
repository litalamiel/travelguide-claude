import { TERMS_VERSION } from './cloud';

/** Who runs the site. Add the business name and country once they're settled; until then only the contact shows. */
const BUSINESS = { name: '', country: '', contact: 'litalamiel@gmail.com' };
const date = new Date(`${TERMS_VERSION}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

const TERMS: [string, string][] = [
  ['Who we are', `This is Travel Maps${BUSINESS.name && `, run by ${BUSINESS.name}, ${BUSINESS.country}`}. Write to us at ${BUSINESS.contact}.`],
  ['Your account', 'You need to be 16 or older. Keep your Google or Facebook login safe, because whoever has it can open your account.'],
  ['Your maps are yours', 'You keep the rights to what you make. You let us store it and show it to the people you share or sell it to, so the app can work.'],
  ['What you may add', 'Add only photos, videos and text that you may use. Nothing illegal, hateful or made to mislead. We can take down content that breaks this, and close accounts that keep doing it.'],
  ['Maps you get', 'A map is for you alone. Don’t copy, resell or share it. If the creator stops selling it, you keep the last version.'],
  ['Buying a map', 'You pay once, and the map opens in your account as soon as the payment goes through. The price on the page is the full price. Stripe handles the payment, and we never see your card number.'],
  ['No refunds', `All sales are final. Look at the preview and what’s inside before you buy. If a map you paid for doesn’t open, write to ${BUSINESS.contact} and we’ll fix it. This doesn’t take away rights the law gives you.`],
  ['Maps you sell', 'Describe the map truthfully and keep it up to date. You are responsible for what is in it.'],
  ['Getting paid', 'Selling has no monthly fee. We keep 10% of each sale and the rest is yours, paid out by Stripe. If a buyer’s payment is returned, for example after a dispute with their bank, your share of that sale goes back too. You report and pay the taxes on what you earn.'],
  ['Check before you go', 'Places close, and hours and prices change. Creators write their own maps, so check anything important yourself.'],
  ['If something goes wrong', 'We work to keep the site running and your maps safe, but can’t promise it never stops.'],
  ['Changes and leaving', 'If these terms change in a way that matters, we ask you to agree again. You can delete your account at any time. If people bought your maps, write to us first so they don’t lose them.'],
];
const PRIVACY: [string, string][] = [
  ['What we keep', 'Your name, email and photo from Google or Facebook. Your maps, places, trips, photos, videos and store. When you agreed to the terms, which maps you got, and what you paid for them. We never get your password or your card number.'],
  ['Reels', 'We keep the reels you import and the corrections you make, without your name, to find places better.'],
  ['Stopping misuse', 'We keep a scrambled code of your internet address that changes every day.'],
  ['Who can see it', 'Only you see your maps, unless you put one in your store. A store shows your name, photo, short text, Instagram link and published maps to everyone. Your email is never shown. Creators don’t see the notes buyers add.'],
  ['Where it is', 'In Europe, with Supabase, which runs our database. Vercel runs the website. When you import a reel, its text and pictures go to Anthropic to find the place, and its text to a translation service. Searches go to the map services. When you buy or sell a map, Stripe handles the payment and gets your email.'],
  ['How long', 'As long as you have an account. We keep a map you delete, so it can be brought back. Deleting your account deletes all your maps, photos and videos for good. We keep the record of each sale for our books.'],
  ['Your choices', `You can download your data or delete your account on the Account page. For anything else, write to ${BUSINESS.contact}. You can also complain to the data protection office in your country.`],
  ['In your browser', 'We keep your login and a copy of your maps in your browser so the site works. We don’t sell your data, show ads or track you.'],
];

export default function Legal({ page }: { page: 'terms' | 'privacy' }) {
  return (
    <>
      <h1>{page === 'terms' ? 'Terms' : 'Privacy'}</h1>
      <p className="acct__date">{date}</p>
      <div className="acct__card acct__legal">
        {(page === 'terms' ? TERMS : PRIVACY).map(([h, t]) => <section key={h}><h2>{h}</h2><p>{t}</p></section>)}
      </div>
    </>
  );
}
