# Urbris changelog

Newest first. One entry per change set to the site or server.

## 2026-12-21
- New private /hikes page. GoPro clips put in the Google Drive folder "Urbris Hikes" become hikes on their own: a Google Apps Script (hikes_setup/drive_watch.gs) checks every 10 minutes, reads only the GPS track and a few still frames from each clip, and sends those to Urbris. The videos stay in Drive. Clips within 3 hours of each other form one hike, with recorded distance, climb, an elevation profile, stills pinned to the trail, dashed lines where the camera was off, and GPX download. Needs a `hikes` table and `HIKE_SYNC_KEY`; steps in hikes_setup/README.md.

## 2026-12-09
- RIBO Level 1 practice on /learn (/learn#ribo), a new Insure track on the Learn home. 128 original questions from the RIB Act, Regulation 991, RIBO by-laws, the Insurance Act, OAP 1 and OPCFs, and standard home and commercial wordings: general insurance (32), automobile (32, including the July 1, 2026 accident benefit reforms and OPCF 49), habitational (30), commercial (25) and travel (9). Mock exam is 100 questions split like the real exam (25/25/25/20/5) with a 75% overall pass and a per-section breakdown. Section practice, retry-missed, 20-correct daily goal, RIBO filter on the Progress page, and five RIBO decks in cue cards. Tests with no per-subject minimum now word their pass rule correctly.
- Cue cards are now reading cards, not questions. Each of the 415 cards states one fact in plain words: hand-written statements for all 187 PSTAR items, and the explanation text for PPL and M1/G1 items (rewritten where it was too terse to stand alone). No flip or answer choices. Two actions per card: "Next" (comes back in 1, 3, 7, 16 then 35 days) or "Read again tomorrow". "← Previous" re-reads the last card. Labels changed from reviewed/seen to read. Existing progress carries over.
- Cue cards on /learn (/learn#cards). All 415 PSTAR, PPL and M1/G1 questions become cards across 24 subjects (14 PSTAR sections, 4 PPL subjects, 6 road sections). Each subject gives a daily set: cards due for review plus up to 10 new ones (5/10/20 setting), taken in order so you work through the material. Front shows the question (choices shown when the question needs them, or on request); back shows the answer, explanation and reference. Rate Again / Got it / Easy: missed cards return later in the session and tomorrow; known cards move out 1, 3, 7, 16 then 35 days. Progress per subject (seen, learning, mastered, last studied), plus reviewed today, day streak, cards seen, mastered and a 14-day chart. "Review all due" mixes every subject's due cards. Keyboard: space to flip, 1/2/3 to rate. Cue cards banner on the Learn home and a nav link. Stored in the browser.
- PPL ground school is live on /learn (/learn#ppl), built on the same engine as PSTAR. 140 original questions written from the CARs and TC AIM across the four PPAER subjects: air law (30), navigation (30), meteorology (38) and general knowledge (42), each with an explanation and a CARs reference where one applies. The mock exam is 100 questions weighted like the real PPAER (20/20/30/30) and only passes at 60% overall and 60% in every subject; anything else shows as a partial pass with a per-subject breakdown. Section practice, retry-missed, a 20-correct daily goal and streak, and PPL now appears in the Progress page filters. The PPL rung on the Private pilot track is marked Live, with its own start button.
- /learn is public again: Learn link back in the homepage nav and on /join, and the noindex tag and header are removed.

## 2026-12-06
- Headline shortened to "Find the quiet." (dropped "Come back safe."), on the homepage and the Book Page footer.
- New direction on the homepage: Urbris is now a planner for solo trips to remote places, for time alone to think. Getting there can mix car, motorcycle, plane and hiking. New headline "Find the quiet. Come back safe.", rewritten tagline, eyebrow (Drive · Ride · Fly · Hike · Alone), logo subtitle "Solo remote travel", and Reach / Prepare / Return points in place of Analyze / Verify / Ride. Main button now reads "Plan a solo trip"; weekly link now offers a new remote place each week. Preview card shows a 4-leg trip with a 38 km signal gap, last light and a check-in time. Page title updated.
- Route Snapshot and Book Page footers no longer use "Let's make roads safer."
- Removed the "Ride with UrbRis" booking button from the homepage.
- /learn is now private by obscurity: no links to it from the homepage or /join, and it is marked noindex (meta tag and X-Robots-Tag header) so search engines skip it. The page still works at its direct URL.

## 2026-11-11
- New Progress page at /learn#progress. Every answer is now logged by day, test and section (practice on answer, mock on submit). Consistency: day streak, longest streak, active days and PSTAR goal days in the last 30, a 12-month activity calendar, and correct/answered bars for the last 30 days with the 20/day goal line. Performance: accuracy, total answered, best mock, mock score trend per test against its pass mark, and accuracy by section (weakest first). Filter by All / PSTAR / M1 / G1. Hover tooltips on every mark. Earlier PSTAR daily counts carried over. Stored in the browser.

## 2026-11-10
- PSTAR daily goal: 20 correct answers a day. Progress card with bar and day streak on the PSTAR menu, a "Today x/20" counter on every question, a toast when the goal is hit, and today's total on the results screen. Practice answers count as you answer; mock answers count when you submit. Stored in the browser.

## 2026-11-04
- New /join membership page for the insurance group: free sign-up (name, email, postal code, optional licences and interests, explicit consent), live X / 5,000 counter, share link, ?src= tracking. Members stored in a Supabase `members` table (one per email); admin CSV export at /members/export.csv for insurer verification. Join links added to the homepage and /learn. Setup steps in MEMBERS.md.

## 2026-11-02
- Flight calculator on /learn (/learn#calc, linked from the nav and the Private pilot track). E6B-style tools that update as you type: wind correction angle, true/magnetic heading and groundspeed; leg time and fuel with CAR 602.88 day/night VFR reserves and an optional fuel-on-board check; runway crosswind/headwind with gusts and a max-demonstrated-crosswind warning; pressure and density altitude with true airspeed; a time-speed-distance solver; and a unit converter. Last inputs are remembered on the device.
- M1 and G1 knowledge-test practice are live on /learn. Original questions from the MTO handbooks: 47 shared rules-of-the-road and signs questions, plus 27 motorcycle (M1 rules, riding skills, hazards) and 10 G1-licence questions. 40-question mock exams at an 80% pass mark, section practice with explanations. One quiz engine now runs PSTAR, M1 and G1, with separate score history for each.
- PSTAR practice now uses the Transport Canada TP 11919 study-guide questions (191 questions, 14 sections) in place of the original set. Answers follow the official TC key; 11 questions from the older edition supplied were set from the CARs where the current key doesn't match their wording. Heliport-markings question 4.10 left out (needs its diagram). Options keep their published order; question numbers shown for cross-reference.
- New /learn section: Ride (M1/M2/M), Drive (G1/G2/G manual) and Fly (PSTAR/ROC-A/PPL) training tracks.
- PSTAR practice is live: 67 original questions across 11 topics, 50-question mock exam scored at 90%, topic practice with explanations and CARs/AIM references, retry-missed, local score history.
- Added a Learn link to the homepage nav.
- Changed the accent colour from orange to green across the site (buttons, highlights, map markers, focus states). Hazard/warning amber unchanged.
- Added `.env.example` listing every environment variable the server reads.
- Added `.env` to `.gitignore`.
- Started this changelog.

## 2026-08-26 (baseline)
- Last commit before the changelog: real curviness measurement and sorting in the Hamilton road database.
