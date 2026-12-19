# she's back in NYC

Trip scheduling for friends. You set your dates once, share one link, and
everyone picks a slot themselves — vaguely ("sometime that week"), roughly
("Thursday-ish"), or exactly ("Thursday 7pm"). Two people who want the same
exact slot end up in a bidding war, and you pick the winner.

Built from the Claude Design handoff in `project/` — see
[docs/design-handoff.md](docs/design-handoff.md) for the original brief and
`chats/` for the design conversation.

**Art direction:** paper cutouts on kraft paper, and a simplified New York MTA
subway palette where each line color means exactly one thing:

| Color  | State        | Means                                  |
| ------ | ------------ | -------------------------------------- |
| grey   | floated      | sometime that week, no day yet          |
| yellow | candidate    | one or more days are on the table       |
| yellow | needs a time | the day is settled, the time is not     |
| orange | soft-held    | tentatively yours, auto-releases        |
| green  | confirmed    | both sides locked it in                 |
| red    | contested    | two people want it, bidding is open     |
| blue   | —            | navigation and merged party threads     |

Nothing reaches confirmed without a time on it. "Needs a time" is the gate:
a day-level plan cannot be locked in as "Friday, at no time at all".

## Running it

```bash
npm install
npm run dev         # Vite on :5173, API worker on :8787
npm run db:seed     # optional, in another shell: demo trip with a live bidding war
```

The tables create themselves on the first request, so there is no migration
step locally either. One ordering catch: on a database created by an older
version, load a page once before seeding, so the column migrations have run —
otherwise the seed's inserts fail against the old table shape.

Open http://localhost:5173. With the demo data seeded:

| Screen         | URL                                  |
| -------------- | ------------------------------------ |
| Host dashboard | `/t/devhosttoken0001`                |
| Invite link    | `/i/devinvitetoken01`                |
| A guest        | `/g/devguesttar0001` (Tar, mid-fight) |
| Tag along      | `/g/devguestsam00001/plans`          |
| Your calendars | `/t/devhosttoken0001/events`         |
| Index of all   | `/screens`                           |

The seed dates are relative to when you run it, so the demo always has a trip
about to happen, a bidding war with hours left, and a soft-hold old enough to
trigger the 72h nudge.

Other scripts: `npm run typecheck`, `npm run build`, `npm run deploy`,
`npm run db:export` (downloads your live data as SQL), `npm run db:schema`
(regenerates `db/schema.sql` from `worker/schema.ts`).

## Deploying it — free, and no terminal needed

Everything runs on Cloudflare's free tier: Workers for the API, D1 for the
database, static assets for the frontend, and a cron trigger for the timing
rules. No credit card, and free projects here do not pause when traffic goes
quiet. The limits (100K requests and 100K database writes a day) are roughly a
thousand times what a trip with a few dozen friends uses.

The whole deploy happens in two browser tabs — GitHub and the Cloudflare
dashboard. Cloudflare runs the build on its own machines, so nothing needs a
command line.

**1. Get this code onto GitHub.** On [github.com/new](https://github.com/new)
create a repository (private is fine). On the empty repo's page, choose **Add
file → Upload files** and drag in the project folder. Skip `node_modules`,
`dist` and `.wrangler` if you have them — they are rebuilt automatically.

**2. Make the database.** In the Cloudflare dashboard, go to **Storage &
Databases → D1 → Create database**. Name it `shes-back-in-nyc`. Open it and
copy the **Database ID**. You do not need to create any tables: the app creates
them itself on its first request.

**3. Paste that ID into `wrangler.toml`.** In your GitHub repo, click
`wrangler.toml`, then the pencil icon to edit. Replace
`REPLACE_WITH_YOUR_DATABASE_ID` with the ID you copied, and commit.

**4. Connect the repo and deploy.** In Cloudflare, go to **Compute (Workers) →
Create → Import a repository**, pick your repo, and set:

| Field          | Value             |
| -------------- | ----------------- |
| Build command  | `npm run build`   |
| Deploy command | `npx wrangler deploy` |

Click deploy and watch the build log. When it finishes you get a live URL like
`https://shes-back-in-nyc.<your-subdomain>.workers.dev`. Open it, create your
trip, and share the invite link it hands you.

From then on, every commit to `main` redeploys — including any change made
through GitHub's web editor.

**A custom domain** is the only thing that costs money, and only because you
buy the domain itself. The `workers.dev` URL is free forever and works fine for
sending to friends.

Links are built from whatever address the page was opened on, so a custom
domain needs no code change. One thing does not carry over between addresses:
the list of trips a browser remembers (and each guest's saved identity) is kept
per address. Set a host passcode (below) so the home page can list every trip
on any domain or device.

**5. Set a host passcode.** In the Worker's **Settings → Variables and
Secrets**, add a **Secret** (not plain text, which a redeploy wipes) named
`HOST_PASSCODE` with a long passphrase only you know. The home page is locked
behind it: nobody can see your trips or create new ones without it, and the
server enforces that, not just the page. Enter it once per device; *lock this
device* at the bottom of the home page signs a device out. With no passcode
set, the home page stays locked for everyone, so set one before first use.

On the home page, trips are listed upcoming first, then past, and each has a
**delete** button (with a confirmation) that removes the trip along with its
guests, plans, bids, and calendars. There is no undo.

### If you do have a terminal

```bash
npx wrangler login
npm run db:create   # paste the printed database_id into wrangler.toml
npm run deploy
```

### Keeping your data

Free tiers are a provider's promise, not a guarantee. `npm run db:export`
writes the whole database to a SQL file, so you can always leave. Worth running
once after a trip.

## How it works

```
index.html + src/     the frontend (React, no router or state library)
worker/               the API, the cron job, and the schema it applies itself
shared/               types and date rules used by both
db/                   generated schema.sql and the demo seed.sql
project/              the original design files (not built or served)
```

One Worker serves both the API and the built frontend, so it is one deploy on
one origin with no CORS.

**There are no passwords.** Access is by unguessable link, the way a shared
calendar invite works: a host link (`/t/…`), an invite link you share
(`/<trip-name>`, e.g. `/nyc-climate-week`, made from the trip's title; older
trips also keep a random `/i/…` link), and a personal link each guest gets (`/g/…`). Each is 128 bits of
randomness. Anyone with a link has that link's access, so treat the host link
as private — and note that this is the reason the app needs a server at all:
the API decides what each link may see, which is how one guest sees that
Thursday is busy without seeing who booked it or what they are doing.

**The state machine has a clock.** A soft-hold nobody confirms gets a check-in
nudge after 72 hours and is released 24 hours before the slot, freeing it for
someone else. That runs hourly as a Cloudflare cron trigger — a static site
could not do it at all.

**Merges and contests are different problems.** A contest is two guests wanting
the same exact slot, resolved by bidding and an award. A merge is two guests
who would be happy together, and it is derived: name another guest in "add a
friend to the plan" and the host sees a merge request.

**A busy day is not a day written off.** A busy block carries optional times
and an optional weekday repeat, so "work, 9:30 to 5:30, weekdays" is one row.
Each day is then reported to guests as free, partly taken, or mostly booked,
with the taken stretches as bare times and no labels — enough to pick around
your working day, not enough to read your diary. The threshold is 70% of an
08:00–23:00 social day, in `shared/dates.ts`.

**Your own calendars come along.** On *your calendar* (`/t/<host token>/events`)
you connect as many calendars as you like (up to eight): Apple Calendar's
*Public Calendar* share links, Google's secret iCal addresses, Outlook's
published ICS, or exported `.ics` files for any you'd rather not publish. The
Worker reads each one, keeps only the events inside the trip's dates, and
re-reads the linked ones every hour on the same cron. An event that appears in
two calendars, like an invite, shows once.

Each event then has three settings. A choice sticks through re-syncs and
covers every repeat of a repeating event:

| Setting   | Guests see                                        |
| --------- | ------------------------------------------------- |
| show      | the title, time and venue, and an "i'm in" button |
| busy only | taken time on the busy strip, no title            |
| hide      | nothing                                           |

New events start as whatever you set as the default (*show*, unless you change
it). All-day events and events marked "show as free" are listed but never
count as busy time, so an all-day "NYC" that spans the trip does not paint
every day as booked.

Guests find your shown plans at *what Mira's up to* (`/g/<guest token>/plans`),
linked from the availability and plan screens. A guest can tag along to as
many as they like, on top of their own plan, and you say yes or no to each
(the dashboard shows how many are waiting), because not every dinner wants a
plus-one. Any number of guests can join the same event, so it never opens a
bidding war. A guest sees how many others are tagging along, never who; you
see the names.

Two privacy notes. Calendar links are secrets like the host link: anyone
holding a published link can read that calendar, so links are only ever
returned to the host link. A good setup is a calendar made for the trip, with
the things people can join, plus your other calendars set to *busy only*. And only the title, the time and the first line of the
location (the venue, not the street address) ever reach a guest: never notes,
attendees or the link.

The reader is `worker/icalendar.ts`: timezones, repeats (daily, weekly,
monthly, yearly, with skipped and individually edited occurrences), and a
cheap first pass that throws out years of history before doing any date maths,
to stay inside the free tier's CPU budget.

**The host decides, never by accident.** Tapping a plan on the dashboard opens
it in full — who, what they said, how precise they were, who they want to
bring — and every action from there is its own deliberate press. Picking a day
for a vague plan hands it back to the guest for a time rather than confirming
anything.

## Deliberate differences from the mock

- **The fake "9:41" status bar is gone**, replaced by a quiet trip name and
  roundel. A real app should not draw a fake phone chrome.
- **The bidding round and deadline chip are visible.** The mock had them hidden
  (`display:none`). With live data, a bidding war has to say what round it is
  and how long is left, or nobody knows the rules.
- **"Synced to your calendar" is now "ready for your calendar"** with a real
  `.ics` download, confirmed plans exporting as `CONFIRMED` and soft-holds as
  `TENTATIVE`. Nothing here writes to your calendar, so the original wording
  would have been a false claim.
- **The landing headline is a field**, defaulting to the mock's "SHE'S BACK.".
  Elsewhere the copy uses the host's name rather than a pronoun, so the app is
  safe to reuse and never guesses.
- **Screens are 390px on desktop, not the mock's 320px**, because these are now
  real screens rather than gallery thumbnails. On a phone they fill the
  viewport. `/screens` is an index of routes, not a pixel copy of the gallery.
- **Slot times are New York wall-clock** (`TRIP_TZ` in `shared/dates.ts`),
  resolved through the real UTC offset for each date so the 24h expiry does not
  drift across a DST change. Change that one constant for a trip elsewhere.

## Email

The app emails the host and guests when something moves, and nudges whoever
is holding things up. It is off until you give it a way to send; until then it
logs what it would have sent and everything else works as before.

**Who hears what.** Nobody is emailed about something they just did.

| When | Host hears | Guest hears |
| --- | --- | --- |
| A guest opens the link for the first time | "Ana opened your link" | their personal link, to keep |
| A guest puts in times | what they picked, and what to do (lock in / pick a day) | — |
| Two guests want the same slot | "bidding war", with a link to the offers | the other guest: "someone else wants your slot" |
| A counter-offer lands | — | everyone else on that slot |
| Host picks a day / locks in / releases / awards / groups | — | what changed and what to do next |
| Guest locks in or lets go | "your turn" or "it's free again" | — |
| Both sides locked in | "it's on" | "it's on" |
| Soft hold is 72h old or 72h away, not locked in | if the host has not locked it | if the guest has not locked it |
| Host picked a day, no time after 48h | — | "what time?" (once) |
| Hold lapses at the 24h mark | yes | yes |
| 9am New York time, if anything waits on the host | a to-do digest | — |

**Turning it on (Resend, free: 100 emails a day).**

1. Sign up at [resend.com](https://resend.com) and create an API key.
2. In Cloudflare: your Worker → **Settings → Variables and Secrets → Add** →
   type **Secret**, name `RESEND_API_KEY`, paste the key.
3. In `wrangler.toml`, set `APP_URL` to your live address (the
   `workers.dev` URL or your own domain). Commit; it redeploys.
4. In the app, open **Trip settings** and add your email.

Until you verify a domain in Resend, it only delivers to the email you signed
up with, from `onboarding@resend.dev` — fine for testing with your own
inbox, but guests will not get anything. To email guests, add your domain in
Resend (**Domains → Add**, then paste the DNS records it shows into wherever
the domain's DNS lives), and set `MAIL_FROM` in `wrangler.toml` to an address
on it, e.g. `She's Back in NYC <hello@yourdomain.com>`.

**Or Cloudflare Email Service** if you are on the Workers Paid plan: uncomment
the `[[send_email]]` block in `wrangler.toml`, onboard your domain under
**Email Service**, and set `MAIL_FROM`. If both are set, Cloudflare wins.

**Opting out.** Every guest email has a "stop these emails" link (and mail
apps show a one-click unsubscribe). Their plan and link keep working. The host
stops their own emails by clearing the email in Trip settings.

## Housekeeping as the host

**Trip settings** (`/t/<host token>/settings`) is where you change the dates,
your name and the headline after the trip exists, manage busy blocks, and
clear out guests. Removing a guest deletes their plan and bids and stops their
link working; it asks twice. "Remove every guest" needs the words typed out,
and keeps the trip, the dates and the blocks.

To remove one person, open their plan from the dashboard — the remove button is
at the bottom, behind a confirmation.

## Not built yet

- **Push notifications.** Email is in (see "Email" above); phone push is not.
- **Live updates.** Screens load fresh data on navigation, but do not update
  while you watch them. Refresh to see a new bid.
- **Deleting a whole trip.** You can empty it of guests, not remove it.
- **Guest-facing "your note was received"** acknowledgement, and the empty
  state for a guest who opens the link before you have set your dates.
- **Writing back to your calendar.** Reading in is live; confirmed plans
  still go out as an `.ics` download rather than appearing in your calendar
  by themselves.
- **Every repeat rule.** The calendar reader skips BYSETPOS, BYWEEKNO,
  BYYEARDAY, RDATE and hourly repeats, reading those events as their first
  occurrence only. Personal calendars rarely use them.
- **Recurring blocks beyond a weekday repeat** — no "first Tuesday of the
  month", and a block with a gap in it (work either side of lunch) is two
  blocks rather than one.
