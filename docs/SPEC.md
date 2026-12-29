# Build: The Bait & Switch Fishing Club web app

You are building a mobile-first website for my fishing club in Maryland. I host free outings, usually once a month. I also want people to be able to book free guided fishing days that I lead. **The only thing anyone pays for right now is renting equipment.** Everything is from land: shore, pier, bank, surf or wading. No boats and no charters, so never add boat features or charter wording.

**The main job of the site:** someone opens it on their phone and within five seconds knows when I'm fishing next, where, and whether it's open to the public or with a specific group. Every other feature comes second to that.

## How to work

1. First, save this prompt to `docs/SPEC.md` and look at the brand sample at `docs/brand/brand-sample.png`. It's a flyer, included only to show my logo, colors, fonts and tone. Don't copy its layout or wording. If the image isn't there, ask me for it.
2. Ask me the questions in "Ask me first", all in one message. Then show me a short plan and wait for my OK.
3. Build one phase at a time. At the end of each phase, run lint, type check, tests and a production build, commit, tell me how to try it, and stop.
4. Never invent facts about fish, regulations, fees, stocking or fishing spots. If you can't source it, mark it `NEEDS REVIEW` and hide it from the public site.
5. Use clearly labeled sample data in development only. Nothing fake goes live.

## Ask me first

- Which email should have admin access?
- First outing: is Saturday, April 10, 2027 right? What are the start and end times, who is it open to, and how many people can come?
- What gear do I have to rent, how many of each, and at what price?

If I don't have an answer yet, use an obvious placeholder and keep going.

## First outing and starter spots

**First outing:** Cash Lake at Patuxent Research Refuge, April 2027. Create it as a draft on Saturday, April 10, 2027, and don't publish it until I confirm the date.

Cash Lake rules, to check against https://www.fws.gov/refuge/patuxent-research/visit-us/activities/fishing before publishing:
- Nontidal water, so guests 16 and older need a Maryland nontidal license
- Open for fishing April through September only, sunrise to sunset
- Fish from the shore or the pier only. No wading, and no fishing from the floating bridges.
- Store-bought worms and lures only, and no lead sinkers

**Other starter spots.** Add these as unpublished until I've visited each one:

| Spot | County | Water | Seating and shelter |
|---|---|---|---|
| Lake Artemesia, 8200 55th Ave, College Park | Prince George's | Nontidal | Covered gazebo on a pier over the lake |
| Guilford Park, 9900 Guilford Rd, Jessup | Howard | Nontidal, half-acre pond | Gazebo, fishing pier and picnic pavilion |
| Fort Smallwood Park, 9500 Fort Smallwood Rd, Pasadena | Anne Arundel | Tidal | 380-foot open pier. Bring chairs. Rentable pavilion in the park |

Give every spot a "Seating and shelter" field with these options: covered at the water, covered nearby, open pier with benches, bring a chair. Show it on outing pages and make it a filter, because many guests want to sit near the action.

## Stack

- Next.js (App Router) and TypeScript, Tailwind, deployed on Vercel
- Neon Postgres with Drizzle
- Resend for email
- Installable PWA with web push
- Zod validation on every form, with rate limiting and a honeypot on public forms

Guests never need an account. They manage an RSVP or booking through a private link in their confirmation email. Only I log in, by emailed magic link limited to an allowlist. Keep secrets in environment variables and maintain `.env.example`.

## Brand

Match the brand sample: a vintage fishing-club T-shirt look, with lots of white space, big friendly type, and black ink-style line art.

| Use | Color |
|---|---|
| Logo green | `#4D934D` |
| Headline and button green | `#21693D` |
| Tagline green | `#377850` |
| Text | black |
| Background | white |

- `#4D934D` is too light on white for small text. Use it only for the logo and large type, and use `#21693D` for buttons, links and small text.
- Fonts, all free from Google Fonts. My Canva design uses Roca One, Bantayog and Red Hat Display, and close matches are fine:
  - **Fraunces** (soft style) in place of Roca One, for the logo and big lowercase headlines
  - **Cabin** in bold, letterspaced caps in place of Bantayog, for labels and short subheads
  - **Red Hat Display** for body text, forms and buttons
- Rebuild the logo as text or SVG. Leave out the fish from the sample, because that copy is watermarked and I don't have the original. Draw a simple, original, ink-style jumping bass as an SVG instead. Don't trace the sample.
- Voice: playful, welcoming and beginner-first. The tagline is "Beginner-friendly fishing with men to do the gross bits." Safety, license and payment text should be plain, with no jokes.
- Meet WCAG 2.1 AA, with large tap targets and strong contrast for reading in sunlight.

## Phase 1: Outings, RSVP, mailing list (must be launchable alone)

**Home:** the next outing as the hero, with date, start and end time, location, who it's for, spots left and an RSVP button. Below it, upcoming outings and a mailing list signup. If nothing is scheduled, show the signup.

**Outings:** list and detail pages.
- Fields: title, date and time (America/New_York), location name, address, map link, parking and meeting-spot notes, water type (tidal or nontidal), target species, what to bring, bathroom and accessibility notes, capacity, waitlist, status (draft, scheduled, changed, canceled, completed).
- Audience, always shown as a badge:
  - **Open to the public**
  - **With [group name], open to guests**
  - **Private: [group name]**. Show the date and badge only. Location and RSVP require an invite code. Let me hide a private outing completely.
- Each spot stores its open season, hours and house rules. Show the rules on the outing page. If I pick a date when the spot is closed, warn me and block publishing until I change it or confirm an override.
- "Add to calendar" button and a good link preview for sharing.

**RSVP form:** short, with questions that appear only when needed.
1. Name, email, optional phone, number of people. Capture the answers below for each person.
2. **Are you coming to fish or to socialize?** People who are only socializing skip the license and gear questions.
3. **Is this person 16 or older?** Store yes or no, not a birthdate. An adult must RSVP for anyone under 18.
4. **Do you already have a Maryland fishing license?** Yes / No / Not sure.
   - Show which one fits the outing's water type: nontidal license for fresh water, Chesapeake Bay & Coastal Sport license for tidal water. Mention the trout stamp when trout is a target.
   - For No or Not sure, explain that they need to buy one before the outing, link to https://dnr.maryland.gov/pages/service_fishing_license.aspx, and send a reminder before the outing.
   - Let me mark an outing as a free fishing day or license-free area, which changes this message. License-free areas may still require a free saltwater registration.
   - Don't hardcode fees. Link to DNR. Don't collect license numbers.
5. **Do you have your own gear, or do you need to rent?** Show rental items, price and remaining quantity, and the total they'll owe. Prevent overbooking. They pay me in person, so don't build online payments. Say clearly that the outing itself is free.
6. Optional: "Want help with the gross bits?" (baiting, unhooking, cleaning)
7. Optional notes, and a consent checkbox linked to waiver text I will supply.
8. A separate, unchecked box to join the mailing list.

Send a confirmation email with a calendar file and a link to edit or cancel. Canceling frees the spot and the gear and offers the spot to the waitlist.

**Mailing list at `/join`:** I'll share this page by link and QR code. It offers invites to meetups, updates on where we're casting next, and voting on locations and times. Use double opt-in, topic preferences and one-click unsubscribe. Generate a print-quality QR code for this page.

**Admin:** easy to use on a phone.
- Create, duplicate, edit and cancel outings.
- For each outing, show totals at a glance: fishing vs. socializing, licensed vs. needs a license vs. not sure, own gear vs. renting, and a packing list of rentals.
- Check-in list and CSV export.
- Changing the time or place, or canceling, prompts me to notify everyone who RSVP'd.

## Phase 2: Notifications, polls, stocking alerts

- **Channels:** email and web push. On iPhone, web push only works after the site is added to the Home Screen, so explain that step and always offer email as the fallback. No SMS yet, but don't make it hard to add.
- **Topics people choose:** new outings, polls, stocked waters. Changes and reminders for an outing always go to its RSVPs.
- **Admin composer:** choose topic or outing, preview, see the recipient count, confirm, send. Keep a log and prevent duplicate sends.
- **Polls:** I post location and time options, subscribers vote once from their email link, and I can turn the winner into a draft outing.
- **Stocked waters:** a page and an alert digest using Maryland DNR's public map service:
  - `https://dnr.geodata.md.gov/dnrdata/rest/services/Fisheries/TroutStockingActivities/MapServer` (layer 0 is points, layer 1 is lines, and it supports JSON and GeoJSON)
  - Inspect the real fields before designing the table. Check daily, store results, and alert only on new records.
  - Trout stocking is seasonal, so an empty feed is normal. Build a good empty state and test with saved sample responses.
  - Credit Maryland DNR, show the last-updated time, and link to https://dnr.maryland.gov/fisheries/pages/trout/stocking.aspx. If the feed fails, keep the last good data, flag it as old, and tell me. I can also post stocking news by hand.

## Phase 3: Fish guide and "Where should I fish?"

**Fish guide:** species found in Maryland waters, filterable by tidal or nontidal, season and beginner-friendliness.
- Each entry: photo or illustration with a confirmed license and credit, how to identify it, look-alikes, where and when to find it from shore, bait and lures, handling tips.
- Start with about 15 species split between fresh and tidal water. Propose the list for my approval. Cite sources, preferring Maryland DNR, and store a last-verified date.
- Don't restate size limits, creel limits or seasons as fact. Link to DNR's current regulations beside a "check before you keep it" note.

**Conditions planner:** the user picks a spot, or "near me", and a day. Show the best time windows, suggested species, suggested lures or bait, and the reasons in plain English.
- Data, called from the server and cached:
  - National Weather Service (`api.weather.gov`) for hourly forecast and alerts
  - NOAA CO-OPS for tides and water temperature at tidal spots
  - USGS Water Data APIs for stream flow, level and temperature where a gauge exists. Use the current API, not a retired one.
  - A local library for sunrise, sunset and moon phase
- Score with clear, tested rules, not a black box: light, wind, rain, pressure trend, tide movement at tidal spots, flow at rivers, and season for the species. Keep the weights in one config file I can adjust.
- Lures come from a lookup table of species, season, water temperature and light. I can edit it in admin.
- **Safety overrides the score.** Lightning, flood, high wind, extreme heat or cold, or an official warning shows "Don't go" and no recommended window for that time.
- Say it's an estimate, not a guarantee. If data is missing, say what's missing and never fill the gap with a guess.
- Spots are curated by me: public shore access, water type, parking, access hours, nearest tide station or stream gauge, and last-verified date.
- Show the forecast on each outing page once it's within range, and warn me in admin if my own outing hits a safety alert.

## Phase 4: Guided fishing days

These are separate from the club outings. An outing is a group event I host. A guided day is a private date someone books with me. **Guided days are free.** Don't show a price, deposit or tip option. Guests can rent equipment the same way they do for outings.

- A page explaining what a guided day includes. Always say it's land-based: shore, pier, surf or wading.
- I set available dates, duration, locations and party size. Maximum party size is configurable and must never exceed 10 anglers.
- The guest requests a date and answers the same fishing, license and gear questions, then I approve or decline. Prevent double bookings with other guided days and with club outings, and make both draw from the same gear inventory.
- Every person 16 or older who will fish must confirm they have the right fishing license. Recheck it in the reminder.
- Handle cancellations and weather rescheduling.

## Not in scope

Online payments, paid guided days (I'd need a Maryland fishing guide license first), boats or charters, native app store apps, SMS, public user profiles, comments, selling merchandise.

## Done means

- On a phone, a new visitor can find the next outing and RSVP in under two minutes.
- I can create an outing from my phone in under three minutes.
- Tests cover RSVP branching, capacity and waitlist, gear inventory, private outing access, notification duplicates, safety overrides, closed-season warnings, and booking conflicts.
- A private outing's location never appears in page source, API responses, link previews, or the sitemap without the invite code.
- The README covers setup, environment variables, scheduled jobs, and how to do common admin tasks in plain language.

Start now with step 1 of "How to work".
