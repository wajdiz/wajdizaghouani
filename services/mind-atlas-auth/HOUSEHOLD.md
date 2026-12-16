# Home Tasks (household app): setup, deployment and tests

Private task app for the household and the housekeeper at
https://wajdizaghouani.com/sites/household/ . It is not listed on /sites, has `noindex`,
and needs a signed-in account that belongs to the household.

## How it is built

| Part | Where | Notes |
|---|---|---|
| Phone/desktop app | `sites/household/` (GitHub Pages) | Static HTML/JS. Installable on the home screen. Same sign-in as the Atlas sites (localStorage key `mind-atlas-auth`). |
| Server API | `pb_hooks/household.pb.js`, `pb_hooks/household_lib.js` | Routes under `/api/hh/*` on the Atlas accounts server (PocketBase 0.40.6). All checks run on the server. |
| Database | `pb_migrations/1765900000_household.js` | 13 `hh_*` collections in the same PocketBase database. Every collection rule is closed, so data is reachable only through `/api/hh/*`. |
| Task list | `household_seed_v18.json` (kept private, NOT in this public repo) | Imported once from the app's Settings page. |

The spec asked for PostgreSQL. This app uses the existing PocketBase server (SQLite) instead,
because the request was to use the same login as the other sites. The data model,
roles, append-only history and migrations are the same as in the spec.

Accounts and roles:
- **owner**: everything, plus people, settings, vendors and the task-list import.
- **supervisor** (shown as "family"): verify, request redo, move or skip missed tasks, answer help, edit tasks, approve shopping and repairs, export and print.
- **housekeeper**: sees her tasks, reports Done / Need help / Not done, sends shopping, food alerts and repair reports, end-of-day report. She cannot change tasks, verify, approve, agree costs or delete anything.
- Only the person a task is assigned to can report it. Events (history) cannot be edited or deleted, even from the admin panel.
- Friday is always a rest day. No routine tasks, reports or overdue alerts on Friday. Moves, extra jobs and redo tasks can never land on Friday.

## 1. Deploy (one time)

1. **Coolify** (https://coolify8.marsadlab.com) > project Mind Atlas > the PocketBase app >
   Environment Variables > add
   `HH_OWNER_EMAILS` = the email of your Atlas account (the one you sign in with on Mind Atlas).
   Several emails can be separated by commas. Leave `HH_TEST_MODE` unset.
2. Press **Redeploy**. Wait for "Running (healthy)".
3. Check https://atlas-api.wajdizaghouani.com/api/health shows `API is healthy`.
   The Atlas sites keep working as before: nothing existing is changed.
4. The website part is already live through GitHub Pages after the push.

## 2. First use (owner)

1. Open https://wajdizaghouani.com/sites/household/ and sign in with your Atlas account.
   Your email must be confirmed.
2. Press **Create household**. You land on Settings.
3. Settings > *Task list (V18)* > choose `household_seed_v18.json` > **Import**. You should see 57 tasks.
   Importing again is safe: existing tasks and your edits are kept.
4. Settings > set the agreed **work start/end** and **breaks**, the **Week 1 start date** of the
   4-week cycle, and any days off. Save.
5. Repairs > **Add vendor** for each approved maintenance number.
6. More > People:
   - **Invite housekeeper**: send her the link or code. On her phone she makes an account
     (or signs in) and joins. The code works once, for 7 days.
   - Or **make her account yourself** (name, email, password) if she has no easy email access.
   - **Invite family member** for other supervisors.
   - **New password** resets the housekeeper's password and shows the new one once.

On her phone: open the link in Safari (iPhone) or Chrome (Android) > Share > **Add to Home Screen**.
Sign-ins last one year and renew on each visit, so she does not type the password again.

## 3. Daily use

Housekeeper: TODAY (one tap on **✓ Done**), THIS WEEK (monthly and weekly-any-day jobs),
SHOPPING (shopping and food alerts), PROBLEMS (repairs, call button after family approval),
More > End of day (send summary; not on Friday).

Family: Overview (due today, missed, need help, clean again, to check, spot checks, repairs,
shopping, food, last end-of-day report), Calendar (week grid and 4-week totals, CSV, print),
Tasks (edit with version history, add weekly tasks, add extra jobs with a workload warning),
Repairs (approve > called > visit > work done > close), More (monthly review, history/audit log
with CSV, print week and 4-week sheets, people, settings).

Print: Calendar > Print, or More > Print. Use the browser's Print dialog and choose
*Save as PDF* for a PDF.

## 3b. Admins, practice, cooking and phone alerts

- **Admins:** emails in `HH_OWNER_EMAILS` (Coolify) or in Settings > "Admins who can join without a code"
  sign in, confirm their email and press **Join as admin**. People > Invite admin also works with a code.
- **Practice:** Home or More > **Try as housekeeper** shows her screens. Taps are kept only in that
  browser tab; nothing is saved or sent. "Exit practice" goes back.
- **Tasks:** switch a job off to remove it from today on (history stays); "+ Add a job" for every day,
  one day a week, once a week, once a month (week 1-4) or one day only.
- **Cooking:** the Cooking tab reads the recipe bank of Dorm Kitchen Atlas live
  (`/sites/dorm-kitchen-atlas/`), so new recipes there appear here. Each planned meal (every weekday or
  one date; breakfast, lunch, dinner, snack; number of people) becomes a cooking job with ingredients,
  steps and the food safety rules. On Dorm Kitchen Atlas, family members of the household see
  "Add to home menu" on each recipe (`sites/household/kitchen-link.js`); students see nothing.
- **Phone alerts:** More > Phone alerts > Turn on, then install the free ntfy app and press
  "Connect this phone". The housekeeper gets "jobs left" reminders at the times in Settings, a
  "send End of day" reminder, and a message when the family answers, asks to clean again, approves a
  repair call or adds a job for today. Never on Friday, in breaks or outside work time. Family members
  get help requests, problems (danger is urgent), food problems, shopping needed today and the End of day
  report. Alerts go through ntfy.sh (or `HH_NTFY_URL`) and can also go by email.

## 4. Backups and data

- PocketBase makes a backup every night at 02:00, kept 14 days, on the same server
  (set in `pb_hooks/settings.pb.js`). The backup includes the household data and photos.
- Recommended: in the admin panel (https://atlas-api.wajdizaghouani.com/_/) Settings > Backups > S3,
  add the Backblaze B2 bucket so a copy is kept off the server.
- Photos: optional, private, served only through the API to household members (the
  housekeeper sees only her own). They are deleted after the number of days set in Settings
  (default 90; 0 keeps them). History lines stay.
- Restore: admin panel > Settings > Backups > choose a backup > Restore.

## 5. Tests

Needs: the PocketBase 0.40.6 binary, Node 20+, Playwright with Chromium,
the private `household_seed_v18.json` and `task_catalog_v18.json`.

```
cd services/mind-atlas-auth/tests/household
HH_SEED=/path/household_seed_v18.json HH_CATALOG=/path/task_catalog_v18.json \
PB=/path/pocketbase sh run.sh
```

It starts a throwaway server on port 8097 with the real migrations and hooks, runs the
API tests, restarts the server to check persistence, then runs the browser tests.
The test-only clock header (`X-HH-Now`) works only when `HH_TEST_MODE=1`.

| Spec acceptance test | Where |
|---|---|
| 1 Friday: no tasks, reminders, reports, overdue flags | api.test.mjs AT1, browser Friday test |
| 2 All V18 tasks, categories and weekdays | api.test.mjs AT2 |
| 3 Done in at most two taps | browser AT3 (one tap) |
| 4 Verify without changing the staff record | api.test.mjs AT4, browser verify test |
| 5 Redo makes a correction task, keeps history | api.test.mjs AT5 |
| 6 Food alerts and shopping reach the dashboard | api.test.mjs AT6 |
| 7 Repair reported, authorized, called, followed up, closed | api.test.mjs AT7 |
| 8 No completion by other users without permission | api.test.mjs AT8 |
| 9 Persists across devices and reloads | api.test.mjs + persist.test.mjs (server restart), browser AT9 |
| 10 Offline/failed sends stay unsynced and retry safely | browser AT10, api.test.mjs AT9+AT10 |
| 11 Week 1-4 and cycle totals, incomplete tasks | api.test.mjs AT11, browser AT11 |
| 12 320px, keyboard, screen-reader basics | browser AT12 |
| 13 Family adds a weekly task without code | api.test.mjs AT13, browser AT13 |
| 14 Printable week and month views, no clipping | browser AT14 (also writes PDFs) |

## 6. Known limits

- Phone pop-ups need the free ntfy app (web push from the server is not possible in PocketBase hooks).
- No separate PIN login: the long sign-in on her own phone replaces it.
- English only (simple English), with a text-size setting.
- Browser tests run in Chromium. iPhone Safari was not tested automatically; check it once
  on her phone after setup.
- "Every 3 months" and "every 6 months" jobs run every 3 or 6 four-week cycles (84 and 168
  days). The family can change the interval per task.

## 3c. Housekeeper PIN sign-in (no email)

- More > People > "Make the housekeeper's account (PIN, no email)": type her name, get a 6-digit PIN (shown once). "New PIN" replaces it; the old PIN stops working at once.
- On her phone she opens /sites/household/, types the PIN under "Housekeeper: sign in with your PIN". Sessions last one year and renew when she opens the app.
- Behind it: a users record with a made-up address (`hk-…@pin.home-tasks.invalid`, never gets mail) and a random password nobody knows. Only an HMAC of the PIN is stored (hh_members.pin_hash, hidden). Optional env `HH_PIN_SECRET` sets the HMAC key.
- Guessing: 5 wrong PINs from one address = wait 15 minutes; 30 wrong in an hour (anyone) = PIN sign-in paused 1 hour; plus 10 requests/minute rate limit. Only active housekeeper members can use a PIN.
