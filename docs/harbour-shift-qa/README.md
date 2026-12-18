# Harbour Shift Hockey League · Winter 2027

**Local retest passed for all six additional fixes. Release sign-off remains pending.** The replay completed 15 games, recorded 69 goals and confirmed Boiler Room as champion. The regular standings stayed at A 9, B 6, D 6, C 3. Separate sign-ins, provider testing and remaining acceptance cases still need evidence.

Codex ran the original checks on 17 December and the follow-up on 18–19 December 2026 using Windows, Node 22.18.0 and the working tree based on `1d9c89f`. The source documents were the 16 December QA findings and the Winter 2027 simulation. Production was unchanged. No outbound messages, real payments or signatures were initiated.

## Evidence and test boundaries

- The [season replay](../../web/tests/harbour-shift.test.mjs) loads the SQL migrations into PGlite, switches database identities and recreates the four named clubs from the plan. It uses generated IDs, seeded eligibility and synthetic document acceptances. It does not clone the client's database or establish nine browser sessions.
- Chromium rendered the application components with simulated requests and fixture data. Screenshots cover the [360 px dashboard](mobile.png), [reduced viewport](keyboard.png), [invitation](invite.png), [payment controls](payment.png) and [G01 in Game centre](centre.png). These are separate checks from database persistence.
- The [full test summary](local-results.txt) records 96 passes, zero failures and zero TODOs. The expanded season replay also passed independently. Type checking and the local production build used placeholder service configuration.
- Chromium rendered the reset page with a simulated authentication client. It rejected expired and incomplete links, handled automatic PKCE exchange, removed fragment credentials and blocked a password update when the account changed. [Password session tests](../../web/tests/password-session.test.mjs) cover the helper. No hosted email was used.
- Run `node --experimental-strip-types --test tests/harbour-shift.test.mjs` from `web` for the season replay. [Original observations](acceptance-results.txt) are preserved as the pre-fix baseline. Use the table below for current results.

## Four approved follow-up fixes

| Change | Evidence |
| --- | --- |
| Playoff overtime | A 2–2 SF1 accepted C09 from C02 at 03:18 in the extra period. The database rejected an untied start, a clock over five minutes, an extra period and a second winning goal. Retrying the winner returned the same event. [Overtime entry](ot.png) |
| Tied playoff results | A 2–2 submission was rejected and no result was stored. Regular draws still worked. The result guard also applies on approval. |
| Game centre | The fixture stays scheduled. A start timestamp and result review state drive live, pending and final displays. A player could not start the game. The submitter could not approve it. Final events stayed locked until a documented correction. The admin view uses the existing game sheet for shots and saves. [Review screen](pending.png) |
| Password links | The reset page uses the tested helper, waits for automatic code exchange and rejects incomplete links. It verifies that the session still belongs to the same recipient before changing the password. |

## Six approved fixes retested on 18–19 December

| Area | Reproduction and local result |
| --- | --- |
| Incident privacy | The anonymous role could no longer query the private table. The public ledger omitted the note for anonymous and unrelated users. The commissioner retained access. |
| Captain boundaries | The database authorized B06 for B, rejected an A lineup change and RSVP edit, and denied self-payment. In a separate transfer check, A06 lost write access and A02 gained access to A only. |
| Suspensions | The lineup, appearance and scoring paths rejected B05. Cancellation did not serve the penalty. Completing the rescheduled G09 served it once. Reopening reversed the credit in a rolled-back copy. |
| Playoff eligibility | The scoring roster, lineup and check-in rejected D12 with two verified games, even after an RSVP. A commissioner verified a third appearance on a copy and D12 became eligible. A reversed payment and a missing waiver each blocked B12 in separate transactions. |
| Bracket | The higher seed was Boiler Room (2), followed by Canal Dogs (4). A direct winner change was denied. After the final began, changing SF1 required a corrected, independently approved sheet and a recorded commissioner review. The correction test ran in a rolled-back copy. |
| Shootout | The [shootout form](shootout.png) recorded three attempts each and supported extra pairs. A 2–1 shootout after a 2–2 game produced a 3–2 SO score in the schedule, public game and live scoreboard. The event log retained four goals. Invalid and undecided attempts were rejected. |

## Required edits## Required edits and observations

| Area | Local result | Remaining verification |
| --- | --- | --- |
| Add player | The database saved Ian Moss as Anchor Kings #1 G. A blank-email retry created no duplicate. An unassigned user could not save. | Reload with the original administrator and repeat with a manager from another team. |
| Import roster | Reused the four club entries. After Ian, 46 additional players were saved. The same 47 rows then added zero. A conflicting batch rolled back. Opening counts were 12 / 12 / 11 / 12. C09 brought the total to 48. | Repeat against a staging copy of the client's existing clubs. |
| Add game | The confirmation showed the season, division, home and away teams, pad, 60 minutes, regular season and Toronto time. Jan 10 at 20:00 stored as Jan 11 at 01:00 UTC. A player could not write fixtures. The component opened G01 in Game centre. | Verify a signed-in save, reload, Game centre and official scoring in one browser session. |
| Import schedule | Mapping an unknown rink kept the pasted row. The database kept manual G01, added 11, then added zero. Three home games and three 20:00 starts per club. | Repeat the full paste and rink creation against staging. |
| Division selection | Add Team handled zero, one and two divisions. Import roster previewed the player and submitted the initial division with one option. | Repeat roster import with two divisions in staging. |
| Setup, domains and staff | Sandbox setup assigned a commissioner and captured an inbox record. A duplicate mixed-case hostname failed. The migration flags the supplied league ID and Demo records as sandbox and preserves their clubs. Managed primary hosts use the configured suffix and uniqueness checks. Custom hosts stay proposed. | Verify actual domain routing, operator assignments, directory exclusion and live reporting after staging migration. No DNS check was performed. |
| Users and access | Five invitation roles followed the filtered league and changed when reopened for another league. A rejected database role update retained the previous membership. | Test each sign-in, revocation on an open page and actual invitation delivery to a controlled inbox. Captured recipient and subject alone do not prove link delivery. |
| Payments | One manual entry gave $0.50 collected and $9,599.50 outstanding. Two gave $1.00 and $9,599.00. A separate simulated $0.50 checkout and repeat produced one receipt. Two refund requests produced one reversal. Invoice creation was unchecked. | Verify processor sandbox checkout and refunds with a test payer. External invoicing, settlement and real signatures were excluded. |
| Interface | Reviewed navigation, controls, labels and currency. Save game remained visible with a 360 × 402 viewport. The public team filter counts teams represented in fixtures. | Verify the physical keyboard, full accessible navigation and public pages signed out. |

## Season and control cases

All rows refer to the database replay above unless a browser check is named. Partial means the listed assertions ran and the case still needs the missing steps. No complete hosted end-to-end pass is claimed.

| Case | Role or view | Status | Actual result and work left |
| --- | --- | --- | --- |
| 01 | Finance | Partial | $9,200 rose to $9,400 once on B12 retry. Decline and match eligibility remain open. |
| 02 | Commissioner, finance | Partial | A separate transaction matched uppercase C09 to one verified test person with #17 and #9. The season replay recorded CASH-09, reached $9,600 and counted four appearances and zero goals. Verify the captain claim, separate waivers and Mill Sunday goal. |
| 03 | Commissioner, T01, T02 | Partial | T01 could no longer score G05. T02 could. Earlier authorship remained. Check the open tablet and reminders. |
| 04 | A06, A02 | Partial | After a simulated grant transfer the prior session lost access and the successor could update A only. Verify captain titles, invitations, billing and privacy in staging. |
| 05 | Commissioner | Partial | G07–G09 had R02, R03, R02 in order. Check decline, reminders and lock. |
| 06 | Commissioner, B05 | Database pass | G09 lineup, verification and scoring were denied. The rescheduled completion served one game. G11 allowed B05 again. |
| 07 | T01, commissioner | Partial | G01 finished 4–2 with periods 1–1, 2–0, 1–1. A07 had two goals and an assist, A02 two assists and B03 two penalty minutes. Goalie stints produced 20 and 22 saves. The anonymous stars query returned A07, A02 and B08 once each. Check power-play handling and rendered public pages. |
| 08 | T01, T02, commissioner | Partial | 54 goals. Anchor Kings 9, Boiler Room 6, Dock Saints 6, Canal Dogs 3. Boiler Room won the tiebreak 3 wins to 2. A07 had 7 goals and 1 assist. A02 had 18 assists. Shots and other-league figures remain open. |
| 09 | T01, commissioner | Partial | G02 changed from 1–2 to 1–1. Dock points fell from 2 to 1. The erroneous goal and assist were removed. Both approvals recorded the actor, time and score. One approved result remained. Verify the public archive. |
| 10 | T02, commissioner | Database pass | SF1 finished A 2–3 C in overtime. SF2 finished B 4–1 D. C09 retained zero regular goals. D had 11 eligible players. Seeds 2 and 4 advanced. |
| 11 | T02, commissioner | Database pass | B09 scored the winner from B02 in P3. Boiler Room beat Canal Dogs 3–2. A separate copy verified 3–2 SO and a paired round. No extra individual goal was added. |
| 12 | Finance, commissioner | Partial | Assignment counts were R01 15, R02 14, R03 1, T01 4, T02 11. At the supplied rates the calculated costs were $6,135 and the simulated balance was $3,465. Check R04, payroll, deposits and archival in staging. |
| 13 | Setup | Partial | Duplicate managed host rejected regardless of case. Verify the original portal independently. |
| 14 | Administrator | Partial | A11 and D12 remained distinct Alex Gill records. Check photo, attendance and playoff isolation. |
| 15 | B06, captain | Database pass | The scoped manager wrote only to B. A lineup and RSVP writes were denied along with self-recording a payment. |
| 16 | Captain, player | Unrun | Check address correction, link invalidation, repeat claim and invoice count. |
| 17 | Commissioner | Partial | Wrong season rejected. Two matching waiver simulations produced one internal record. Verify the directory and actual clearance. |
| 18 | Finance | Partial | B12 refund replay yielded $9,400 once. Recollection restored $9,600. Verify open invoice balance in the provider sandbox. |
| 19 | Anonymous | Partial | Anonymous and unrelated accounts could not read the incident note. Public schedule and star records were checked. Verify signed-out player, team and archive screens. |
| 20 | T01, commissioner | Partial | Submitting a stale 0–0 tie after the opening goal failed. The goal remained once. Verify simultaneous edits on two tablets. |
| 21 | T01 | Partial | Repeated event ID returned one goal and the board agreed. Test disconnect, reconnect and retry on a device. |
| 22 | T02, commissioner | Database pass | The tie could not be submitted. Changes to an advancing team after F01 began required commissioner review of the corrected result. The review actor was recorded. |
| 23 | D12, commissioner | Database pass | Two confirmed appearances and one RSVP did not qualify D12. A third verified appearance on a separate copy qualified him. |
| 24 | Commissioner | Partial | Same-pad overlap failed. The free 18:45 move preserved 12 games and was rolled back. Verify notifications and calendars. |
| 25 | Commissioner | Database pass | Weather cancellation did not serve the suspension. G09 was rescheduled before G11 and completed. Only one service credit was recorded. |
| 26 | Commissioner | Unrun | Check forfeit totals on a restored copy. |
| 27 | Roster | Database pass | A duplicate A07 was rejected while B07 existed. Changing A08 to 88 kept jersey 8 in the saved G01 lineup and preserved 6 goals and 1 assist. |
| 28 | Commissioner | Unrun | Verify emergency goalie approval, waiver and expiry. |
| 29 | T01 | Database pass | Rejected a negative clock, fourth regulation period, self-assist and duplicate assist. Unassisted goal allowed. Final totals matched. |
| 30 | Mobile browser | Partial | Save game and [Save penalty](penalty.png) stayed visible at 360 × 402. The penalty form sent two minutes and 09:10. Check team selection, check-in and refresh with a physical keyboard. |
| 31 | Commissioner | Unrun | Verify season rollover, clean balances, fresh waivers and archived results. |
| 32 | Commissioner, T01 | Partial | A second database restored 47 players, opening counts and zero games or results. Recreated G01 and replayed the result, period scores, saves, stars and key stats. Remaining G01 checks follow case 07. |

## Release dependencies

The [league operations](../../web/supabase/migrations/202612170001_league_operations.sql), [Game Centre](../../web/supabase/migrations/202612170002_game_centre_results.sql) and [integrity](../../web/supabase/migrations/202612180001_league_integrity.sql) migrations have run only in local test databases. Validate all three in order in isolated staging. Production reporting still reflects the original records. Check the administrator's database assignment and reconcile any legacy privileges stored only in editable user metadata. The updated access path relies on trusted application metadata and database roles. Keep test and live accounts separate.

Run the nine role checks with separate sessions. Database fixtures covered a platform administrator, commissioner, scheduling administrator, finance, player, timekeeper and referee. The organization probe used an unassigned identity. The manager checks used trusted team grants on synthetic accounts. They cannot establish the positive organization or manager permissions. Test game-specific access through real invitations as well as official assignments.

Before staging, confirm each team manager has the correct team and league in their trusted assignment. A league-wide captain role alone cannot identify a team. The new verification control on the game sheet records actual appearances. Existing approved sheets retain their historical reporting basis. Prior appearances must be verified for playoff eligibility. Confirm each team's billing model, fee and prior payments before testing the fee gate.

The remaining unrun cases are 16 (invitation reissue and claim), 26 (forfeit), 28 (emergency goalie) and 31 (rollover). P1 owners and retest dates remain unassigned.
