# The Bait & Switch Fishing Club

The club's website: the next outing, RSVPs, gear rental and the mailing list. The full plan is in [docs/SPEC.md](docs/SPEC.md). Phase 1 is built.

## Going live

In Vercel, open the project, then **Settings → Environment Variables**. Add these, then redeploy.

| Name | What it is |
|---|---|
| `DATABASE_URL` | Set for you when Neon is connected to the project |
| `ADMIN_EMAILS` | The email that can log in to `/admin`. Separate several with commas |
| `RESEND_API_KEY` | From resend.com, under API Keys |
| `EMAIL_FROM` | Who emails come from, like `The Bait & Switch Fishing Club <hello@your-domain.com>` |
| `EMAIL_REPLY_TO` | Optional. Where guest replies go |
| `SITE_URL` | Your web address, like `https://your-domain.com`. Leave it out to use your main `vercel.app` address |
| `CRON_SECRET` | Any long random string. Turns on the daily job |

**No domain yet?** Set `EMAIL_FROM` to `The Bait & Switch Fishing Club <onboarding@resend.dev>`. Resend will then deliver only to the email on your own Resend account. That's enough for you to log in, but guests won't get anything until you verify a domain in Resend.

Never put real values in this repository: it's public. `.env.example` lists every setting.

Each deploy updates the database by itself. The first one adds your four spots and two draft outings, all unpublished, plus the $15 fishing kit.

## Common jobs

Go to `/admin` and enter your email. Tap the link we send you.

- **Offer rental gear:** Gear → set a price and how many you have → tick "Offer this to guests" → Save.
- **Running out of gear:** with "Take requests when I run out" ticked, guests can still rent after your last one is taken, and you get an email saying how many to buy and by when. Requests stop when there isn't a full business day (Monday to Friday, holidays not checked) left before the outing. After you buy more, raise the number under Gear.
- **Publish an outing:** open its spot under Spots, check every detail and rule, tick "I've checked these details", and save. Then open the outing and tap Publish. If the spot is closed that day, you have to change the date or confirm you're allowed.
- **Create an outing:** New outing → fill in the form → Save draft → Publish. Or open an old one and tap Duplicate.
- **Change the time or place:** Edit → Save. You'll be asked whether to email everyone who RSVP'd.
- **Cancel:** open the outing → Cancel outing → Email everyone.
- **Private outing:** choose "Private group". Share the invite link from the outing's page. Everyone else sees only the date and the group's name.
- **On the day:** open the outing for the packing list and Check in buttons.
- **Waiver:** Settings → paste the text → Save. Guests must agree from then on. RSVPs work without one.
- **QR code:** Settings → SVG for print. A code for your main `vercel.app` address keeps working after you add a domain, as long as you don't rename or delete the Vercel project.

## What happens automatically

A job runs once a day (about 8 or 9 AM in Maryland):

- License reminder to people who said No or Not sure, up to 7 days before
- Reminder to everyone going, up to 2 days before
- Waitlist offers that ran out go to the next group
- A last reminder to you if you still need to buy gear
- Finished outings are marked completed
- Emails that failed are tried again

Waitlist offers last 24 hours, or 3 hours when the outing is under 48 hours away. Lapsed offers also move on whenever someone opens the outing's page.

## Running it on a computer

Needs Node 22 and Postgres.

```bash
npm install
cp .env.example .env.local   # then edit it
npm run db:migrate
npm run db:sample            # optional: fake outings marked SAMPLE, local only
npm run dev
```

With no Resend key, emails (including login links) print in the terminal.

Checks:

```bash
npm run lint
npm run typecheck
npm test                     # wipes the TEST_DATABASE_URL database, whose name must end in _test
npm run build
npm run test:leaks           # runs the built site and proves private outings stay private
```

After editing `src/db/schema.ts`, run `npm run db:generate`.

## How it fits together

- `src/lib/booking.ts`: capacity, gear and waitlist. One booking runs at a time, so nothing gets overbooked.
- `src/lib/public-outings.ts`: the only way outing data reaches public pages.
- `src/lib/mailer.ts`: every email is saved with a unique key before sending, which prevents duplicates.
- `src/lib/season.ts`: closed seasons and hours.

The Fraunces font in `assets/fonts` is under the SIL Open Font License. The bass drawing is original.
