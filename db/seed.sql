-- Demo data matching the design's cast, for local development.
--
-- Dates are relative to when you run this, so the demo always has a trip that
-- is about to happen: a live bidding war, a soft-hold old enough to trigger
-- the check-in nudge, and a merge request waiting on the host.
--
-- Fixed tokens, so the dev URLs are stable:
--   host   → /t/devhosttoken0001
--   invite → /i/devinvitetoken01
--   guest  → /g/devguesttar0001   (Tar, mid bidding war with Jamie)
--   guest  → /g/devguestsam00001/plans   (Sam, who could tag along to Mira's plans)
--
-- Re-runnable: clears the demo trip first.

DELETE FROM trips WHERE id = 'trip_demo';
DELETE FROM busy_blocks WHERE trip_id = 'trip_demo';
DELETE FROM guests WHERE trip_id = 'trip_demo';
DELETE FROM threads WHERE trip_id = 'trip_demo';
DELETE FROM bids WHERE trip_id = 'trip_demo';
DELETE FROM slot_awards WHERE trip_id = 'trip_demo';
DELETE FROM calendar_events WHERE trip_id = 'trip_demo';
DELETE FROM calendar_choices WHERE trip_id = 'trip_demo';

INSERT INTO trips (id, host_token, invite_token, title, host_name, headline, start_date, end_date, created_at)
VALUES ('trip_demo', 'devhosttoken0001', 'devinvitetoken01', 'NYC — Climate Week', 'Mira',
        'SHE''S BACK.', date('now', '+3 days'), date('now', '+13 days'),
        strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-6 days'));

-- An all-day block, plus a part-day weekday block with a lunch gap, so the
-- three busy levels and the "free evenings" case all show up in the demo.
INSERT INTO busy_blocks (id, trip_id, label, start_date, end_date, start_time, end_time, weekdays) VALUES
  ('bb_demo_1', 'trip_demo', 'Hackathon', date('now', '+6 days'), date('now', '+7 days'), NULL, NULL, ''),
  ('bb_demo_2', 'trip_demo', 'Work',      date('now', '+3 days'), date('now', '+13 days'), '09:30', '12:00', '12345'),
  ('bb_demo_3', 'trip_demo', 'Work',      date('now', '+3 days'), date('now', '+13 days'), '13:30', '17:30', '12345');

INSERT INTO guests (id, trip_id, token, name, email, relationship, created_at) VALUES
  ('g_tar',   'trip_demo', 'devguesttar0001',  'Tar',   'tar@example.com',   'friend', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-5 days')),
  ('g_jamie', 'trip_demo', 'devguestjamie001', 'Jamie', 'jamie@example.com', 'friend', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-5 days')),
  ('g_sam',   'trip_demo', 'devguestsam00001', 'Sam',   'sam@example.com',   'friend', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-4 days')),
  ('g_priya', 'trip_demo', 'devguestpriya001', 'Priya', 'priya@example.com', 'friend', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-4 days')),
  ('g_mom',   'trip_demo', 'devguestmom00001', 'Mom',   'mom@example.com',   'family', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-5 days')),
  ('g_alex',  'trip_demo', 'devguestalex0001', 'Alex',  'alex@example.com',  'work',   strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-3 days')),
  ('g_dad',   'trip_demo', 'devguestdad00001', 'Dad',   'dad@example.com',   'family', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-5 days'));

-- Tar and Jamie both called the same 7pm slot → contested, bidding still open.
INSERT INTO threads (id, trip_id, guest_id, fidelity, slot_date, slot_time, candidate_dates, plan_note, plus_one, state, soft_held_at, guest_locked_at, host_locked_at, nudged_at, released_reason, party_id, updated_at) VALUES
  ('t_tar',   'trip_demo', 'g_tar',   2, date('now', '+5 days'), '19:00', '', 'that ramen spot', NULL,    'candidate', NULL, NULL, NULL, NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-8 hours')),
  ('t_jamie', 'trip_demo', 'g_jamie', 2, date('now', '+5 days'), '19:00', '', 'dinner',          NULL,    'candidate', NULL, NULL, NULL, NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-7 hours')),
  -- Sam named Priya in "add a friend to the plan" → merge request on the dashboard.
  ('t_sam',   'trip_demo', 'g_sam',   0, NULL,                   NULL,    '', 'that week',       'Priya', 'floated',   NULL, NULL, NULL, NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-4 days')),
  ('t_priya', 'trip_demo', 'g_priya', 1, date('now', '+9 days'), NULL,    '', 'that week',       NULL,    'needs_time',   NULL, NULL, NULL, NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-4 days')),
  -- Held for 80 hours with nobody locking it in → the 72h check-in nudge fires.
  ('t_mom',   'trip_demo', 'g_mom',   2, date('now', '+8 days'), '13:00', '', 'coffee',          NULL,    'soft_held', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-80 hours'), NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-80 hours'), NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-80 hours')),
  ('t_alex',  'trip_demo', 'g_alex',  1, NULL,                   NULL,    date('now','+7 days')||','||date('now','+10 days')||','||date('now','+11 days'), 'quick coffee', NULL, 'candidate', NULL, NULL, NULL, NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-3 days')),
  ('t_dad',   'trip_demo', 'g_dad',   2, date('now', '+4 days'), '19:00', '', 'dinner',          NULL,    'confirmed', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-5 days'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-5 days'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-5 days'), NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-5 days'));

INSERT INTO bids (id, trip_id, slot_key, guest_id, text, created_at) VALUES
  ('bid_1', 'trip_demo', date('now', '+5 days') || '|19:00', 'g_tar',   '🐑 bring a sheep',            strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-6 hours')),
  ('bid_2', 'trip_demo', date('now', '+5 days') || '|19:00', 'g_jamie', '📜 wrote a haiku',            strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-5 hours')),
  ('bid_3', 'trip_demo', date('now', '+5 days') || '|19:00', 'g_tar',   '🐑 sheep, plus I drive',      strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-4 hours')),
  ('bid_4', 'trip_demo', date('now', '+5 days') || '|19:00', 'g_jamie', '📜 haiku + laundry, 1 month', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-3 hours'));

-- Mira's own calendar, as if synced from a published iCloud link: a gallery
-- opening Priya has already tagged along to, a run anyone can join, a
-- dentist appointment shown to guests as busy time only, and an all-day
-- "NYC" event hidden because it just spans the whole trip.
UPDATE trips SET calendar_source = 'file', calendar_synced_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-20 minutes'),
                 calendar_default = 'shown'
 WHERE id = 'trip_demo';

INSERT INTO calendar_events (id, trip_id, uid, title, location, start_date, start_time, end_date, end_time, free) VALUES
  ('ev_gallery', 'trip_demo', 'ev_gallery', 'Gallery opening at Pace', 'Pace Gallery', date('now', '+4 days'), '18:00', date('now', '+4 days'), '20:00', 0),
  ('ev_run',     'trip_demo', 'ev_run',     'Hudson River run',        'Pier 45',      date('now', '+6 days'), '07:30', date('now', '+6 days'), '08:30', 0),
  ('ev_dentist', 'trip_demo', 'ev_dentist', 'Dentist',                 NULL,           date('now', '+9 days'), '10:00', date('now', '+9 days'), '11:00', 0),
  ('ev_market',  'trip_demo', 'ev_market',  'Holiday market wander',   'Union Square', date('now', '+10 days'), NULL,   date('now', '+10 days'), NULL,   0),
  ('ev_nyc',     'trip_demo', 'ev_nyc',     'NYC',                     NULL,           date('now', '+3 days'), NULL,    date('now', '+13 days'), NULL,   1);

INSERT INTO calendar_choices (trip_id, uid, visibility) VALUES
  ('trip_demo', 'ev_dentist', 'busy'),
  ('trip_demo', 'ev_nyc',     'hidden');

-- Priya tagged along to the gallery opening instead of waiting on a time.
UPDATE threads
   SET fidelity = 2, slot_date = date('now', '+4 days'), slot_time = '18:00', candidate_dates = '',
       plan_note = 'tagging along: Gallery opening at Pace', state = 'soft_held',
       soft_held_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 days'), event_id = 'ev_gallery'
 WHERE id = 't_priya';
