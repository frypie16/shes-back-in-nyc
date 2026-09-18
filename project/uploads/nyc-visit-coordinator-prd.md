# "She's Back in NYC" — Product Requirements Document (v0.1)

## 1. One-line summary
A personal, link-based mobile-web app that lets a periodic NYC visitor track soft, evolving availability from many different people at once, turn it into confirmed plans without double-booking, and do it with a tone that feels like reuniting with people, not booking a client call.

## 2. Problem statement
Every trip, the host reconnects with a large, mixed network (family, in-laws, college friends, other friends, professional contacts) while juggling a fixed reason for being in town (work, an event, a hackathon) and limited free time. Two things make this hard today:

1. **Fragmentation.** Conversations about availability happen across many separate threads (text, email, in-person), each with a different person's own uncertain schedule, and nothing lives in one place.
2. **Ambiguous commitment state.** Most offers start as soft signals ("I might be free that Tuesday, or maybe Thursday, will confirm") rather than firm holds. The host has no reliable way to know whether a soft slot is still open, so they cannot responsibly offer it to someone else, which either wastes time (holding a slot that falls through) or causes double-booking (offering it twice).

Everything else the host described (fun bidding for contested slots, opting into a personal bucket list) is real but secondary. This PRD optimizes for problems 1 and 2.

## 3. What this is
- A **host-centric personal tool**, built first for one person's own use, not a multi-tenant scheduling platform.
- A **single shared link** the host sends to anyone they might want to see, that opens a lightweight mobile-web page. No password-based login: a guest identifies themselves the first time with just a name and an email, which the app uses to recognize them if they return to the link later.
- A system with an explicit **tentative-to-confirmed state machine**, so "maybe Tuesday" is a tracked, visible state rather than a mental note or a generic calendar hold.
- A **relationship-aware** experience: guests self-identify as family, friend, or professional contact, and that tag changes what interactions are available to them (see Section 6).
- A **playful, warm interface**: simple NYC sketch-style graphics, light animation, a landing page built around a "welcome back" feeling rather than a corporate booking-page feeling.

## 4. What this is not (v1 scope guardrails)
- Not a general-purpose scheduling SaaS product for other people to sign up and use for their own trips (that is a possible v3+ direction, not this PRD).
- Not a replacement for the host's calendar of record. Confirmed plans sync to or are mirrored on the host's personal calendar; the app is the negotiation layer sitting in front of it.
- Not a group-poll tool (Doodle-style "find one slot for everyone"). Each thread is between the host and one guest (or one small group the guest brings), not an all-invitees-vote-together mechanic.
- Not an event/RSVP platform for the host's personal bucket list (museums, food spots, a hackathon, etc.). That is explicitly deferred to v2.
- Not, in v1, an account-based, cross-device guest experience. Guests interact through a link; anything more (login, notifications by app rather than text) is a later consideration.

## 5. Core user flows

### 5.1 Host flow
1. Host creates a **trip** (e.g., "NYC — Climate Week hackathon, Sept 14 to 22") with a date range and, optionally, blocks that are already unavailable (work commitments, the hackathon itself).
2. Host shares one link with everyone they want to potentially see.
3. As guests respond, the host sees a single dashboard of all threads, each tagged with a state (see 5.3) and a relationship type.
4. When two or more guests want overlapping windows, the host either resolves it directly, or — for non-family relationship types — opens the fun "counter-offer" mechanic (Section 6).
5. Confirmed plans push to the host's calendar automatically.

### 5.2 Guest flow
1. Guest opens the link on their phone (mobile-first).
2. On first visit, guest enters their name and email (this is how the app recognizes them if they come back to the same link later, without a password) and selects their relationship to the host (family, friend, professional contact — used for tone and for whether bidding is available; not shown to other guests, except in the contested-bidding case among friends, see Section 6).
3. Guest proposes availability in whatever fidelity they currently have: a firm slot, several loose candidate dates, or a fuzzy "sometime that week." All three are valid inputs, not just firm slots — this is the core differentiator versus Calendly-style tools, which assume the guest already knows their firm availability.
4. Guest can add context: what they want to do, where, or pick from a short list of things the host has said they want to do in NYC (a v1-lite, single-guest-only version of the bucket-list idea — full opt-in list stays v2).
5. After submitting availability, the guest sees their own simple status view: their own thread in full detail (Section 5.3), plus a lightweight, anonymized read of how tight the host's trip is overall — other people's slots shown only as generic "busy" blocks, with no names or details attached. This is informational only and never restricts what the guest can propose; a guest can still put in a request for an already-tight day.
6. Guest gets a simple confirmation or "still pending" message once the host responds; the same link works to check status again later.

### 5.3 The tentative-hold state machine
This is the mechanical core of the product. Every proposed time between the host and one guest moves through explicit states. **Default rule: a thread's state is always visible to the host and to that thread's own guest** — a guest should always be able to see exactly where their own plan stands. The one exception is the Contested state, where visibility deliberately widens to the other guest(s) involved in the same overlap, as the mechanism behind the bidding feature (Section 6).

| State | Meaning | Who can see it | Transitions out |
|---|---|---|---|
| Floated | Guest gave a fuzzy signal ("maybe that week") with no specific slot yet | Host and that guest | Guest narrows to a candidate slot, or it expires |
| Candidate | A specific date and time range has been proposed by either side | Host and that guest | Host soft-holds it, or proposes an alternative |
| Soft-held | Host has provisionally reserved this slot for this guest | Host and that guest; reflected as "tentative" on host's own calendar | A check-in nudge goes to both sides at 72 hours before the slot if it's still soft-held; either side confirms, either side releases it, or it auto-expires at the 24-hour mark if still unconfirmed |
| Contested | Two or more guests have soft-held or candidate interest in overlapping time | Host, and — for friends only — the specific guests involved in this particular overlap (not the whole guest list) | Host resolves manually, or the friends-only bidding mechanic plays out and the host makes the final call (Section 6) |
| Confirmed | Both sides have committed | Host and that guest | Cancellation moves it back to released |
| Released | A soft-hold expired or was explicitly dropped | Host and that guest only; not shown to unrelated guests | Can become a new candidate |

No other guest ever sees the details of a thread they are not part of. What every guest can see, regardless of their own thread state, is the anonymized "tight days" view described in Section 5.2 (busy blocks with no names attached).

Design intent: a soft-held slot should behave differently from a confirmed one on the host's real calendar (visually distinct, and never presented to a second guest as if it were fully open, but also never silently blocking the host from exploring alternatives).

## 6. Relationship tiers and the bidding mechanic
- On first contact, each guest is tagged as **family**, **friend**, or **professional contact** (host can override manually).
- Family and professional contacts always get a straightforward, no-competition experience: first reasonable proposal wins, no contested-slot mechanics shown to them, ever. Bidding is a friend-only feature, deliberately — it needs the informality of a friendship to land as fun rather than as a strange dynamic with a colleague or a relative.
- When a slot is contested among two or more **friends**, this is the one case where the app deliberately breaks the "your thread is private" rule: the friends involved in that specific overlap can see each other's offers and escalate directly, in real time. This is the whole point of the feature — it should read as an inside joke between the host's friends, not a quiet backend negotiation.
- The tone should be intentionally unhinged rather than a polite counter-offer: friends should feel encouraged to escalate with absurd, creative, over-the-top offers (bringing a sheep, writing a haiku about the host, promising to do the host's laundry for a month) rather than reasonable ones. The product should nudge toward silliness in its copy and prompts (e.g., "counter-offer" language rather than businesslike "bid" language).
- The host still makes the final call — this is a fun escalation mechanic, not an automatic auction that resolves itself. The host can end the bidding at any point and award the slot.
- Guests only ever see this for the specific slot they are personally contesting — they are not shown other, unrelated contested slots between other friends.

## 7. Small groups: friends who already know each other
A separate case from bidding: sometimes two or more guests aren't competing for the host's time at all — they'd actually like to be seen together (e.g., two friends who know each other, or the brother and the in-laws). Full automatic social-graph matching ("show me any other guest I might know") is out of scope for v1, since it either requires guest accounts or gets into uncomfortable territory around exposing who else is talking to the host. Instead, v1 handles this host-mediated:

- When submitting availability, a guest has an optional "loop someone else in" field, where they can name another person they'd like to include (a name is enough; the app does not require this person to already be a guest).
- The host sees this note on the thread and can **merge** two or more individual threads into a single **party thread**. Once merged, everyone in that party thread sees the same shared state and each other's names (they already know each other, since they asked to be grouped) rather than the anonymized view used elsewhere.
- This keeps the host in control of who gets grouped with whom, avoids building a general contact-matching system in v1, and directly solves the "I have two friends who know each other and it'd be nice to see them together" case.
- A more automatic version — where mutually consenting friends can passively see that another friend of the host is "around" on similar dates and request to join without the host mediating every merge — is a reasonable v2 idea, but it needs its own opt-in/consent design (so no guest is ever surfaced to another guest without agreeing to it first) and is deferred for now.

## 8. Design and tone direction
- Landing page concept: "She's Back in NYC" (or equivalent phrasing) — a warm, personal framing rather than a utility framing.
- Visual language: simple, hand-drawn-style NYC sketches (skyline, subway, a coffee cup, a yellow cab) with light, playful animation on state changes (a slot lighting up when confirmed, for example).
- Color: warm and colorful, deliberately the opposite of the neutral gray/blue of typical scheduling SaaS.
- Copy tone: first-person and casual ("I might be free that week too — want to grab dinner?") rather than transactional ("Please select an available time slot").
- Mobile web first; desktop web is an explicit v2+ concern, not a v1 requirement.

## 9. V1 feature list (in scope now)
- Trip creation with date range and pre-blocked busy time.
- Single shareable link; guest identifies with name and email on first visit, no password.
- Guest relationship tagging (family, friend, professional contact).
- Fuzzy, candidate, and firm availability input from guests.
- Guest-facing status view: full detail on their own thread, plus an anonymized "tight days" view of the host's overall trip.
- Host dashboard showing all threads and their state.
- Full tentative-hold state machine (Section 5.3), with a 72-hour check-in nudge and a 24-hour-before-slot default expiry on soft holds.
- Contested-slot detection with manual host resolution.
- Friends-only, guest-visible, deliberately unhinged counter-offer mechanic for contested slots (Section 6).
- Host-mediated party threads for guests who ask to be grouped with someone they know (Section 7).
- One-way sync of confirmed plans to the host's personal calendar.
- NYC-sketch visual identity and "welcome back" landing page.

## 10. V2 and later (explicitly out of scope for now)
- Full bucket-list feature: host-published list of activities that any guest can opt into, with capacity limits.
- Passive, mutual-consent friend discovery (seeing that another friend is "around" without the host mediating a merge).
- Multi-trip history and analytics (e.g., "who did I always miss last time").
- Desktop-optimized experience.
- Generalizing beyond a single host to a multi-tenant product other people could use for their own trips.

## 11. Decisions locked for v1
- Soft holds get a check-in nudge to both sides at 72 hours before the slot, and auto-expire at 24 hours before the slot if still unconfirmed.
- No cap on how many friends can pile into one contested-slot bidding thread for v1; revisit only if it proves unwieldy in practice.
- Party-thread merges (Section 7) rely on host judgment before merging — no separate consent flow for the person being looped in. Noted assumption, not expected to be an issue at this scale: since a merge only happens after a guest has explicitly asked to loop someone in, the host should sanity-check who is being named before merging, rather than the app requiring a formal opt-in from the named person.
- One-way calendar sync (app to host's calendar) is sufficient for v1.

## 12. Success criteria for v1
Since this starts as a personal tool, success is simply: on the next NYC trip, the host can answer "who am I still waiting to hear from, and what's still open" at a glance, without a mental model of five separate chat threads, and does not double-book or lose track of a soft hold.
