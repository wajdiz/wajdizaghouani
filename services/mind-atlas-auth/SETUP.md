# Mind Atlas accounts server: setup

What it is: PocketBase 0.40.6 (one small program with its own database) at
https://atlas-api.wajdizaghouani.com, on the KVM 8 (148.230.123.192), in its own
Coolify project. It is separate from MARSAD: Mind Atlas users are not MARSAD users.

It stores only: name, email, password (hashed) and each person's learning progress.
The same accounts serve every Atlas site: one sign-in works on all of them. Progress is
kept per site, one collection each: `progress` (Mind Atlas), `society_progress`
(Society Atlas), `ai_progress` (AI Atlas), `health_progress` (Healthy Living Atlas).

Adding a new site: (1) add a migration here that copies 1765200000_ai_progress.js with a
new collection name, then Redeploy in Coolify; (2) add one line before </body> of the
site's page, listing the localStorage keys it uses:
<script src="/sites/shared/atlas-account.js" data-collection="NEW_progress"
  data-keys="key1,key2" data-site="New Atlas" data-mount="header nav"></script>
The Sign in button stays hidden until the server has that collection.
(3) Add a card for it on sites/index.html.
Email (confirm address, reset password) goes through Resend from mail.marsadlab.com.
A backup of the database is made every night at 02:00 (kept 14 days, on the same server).

The websites (sites/mind-atlas and sites/society-atlas) show "Sign in" only when this server answers,
so nothing breaks before setup is done.

## 1. DNS (GoDaddy, domain wajdizaghouani.com)

Add one record (do not change existing ones):

| Type | Name | Value | TTL |
|---|---|---|---|
| A | atlas-api | 148.230.123.192 | 600 seconds |

## 2. Resend key

resend.com > API Keys > Create API key. Name `mind-atlas`, permission "Sending access",
domain `mail.marsadlab.com`. Copy the key (shown once).

## 3. Coolify (https://coolify8.marsadlab.com)

1. Projects > + Add > name `Mind Atlas` > open it > `production`.
2. + New > Public Repository > `https://github.com/wajdiz/wajdizaghouani` > Check repository.
3. Branch `main`. Build pack: **Docker Compose**. Base directory: `/services/mind-atlas-auth`.
   Docker Compose location: `/docker-compose.yml`. Continue.
4. Service `pocketbase` > Domains: `https://atlas-api.wajdizaghouani.com:8090` > Save.
   (The `:8090` tells Coolify which port inside the container to use; the public address has no port.)
5. Environment Variables, fill in (lock them as secrets):
   - `PB_ADMIN_EMAIL`: your email (admin panel login)
   - `PB_ADMIN_PASSWORD`: a new long password, kept in your password manager
   - `SMTP_PASSWORD`: the Resend key from step 2
6. Deploy. Wait for "Running (healthy)".

## 4. Check

- https://atlas-api.wajdizaghouani.com/api/health shows `API is healthy`.
- https://wajdizaghouani.com/sites/mind-atlas/ shows "Sign in" at the top right
  (hard-refresh). Create an account, open the confirmation email, sign in on a phone:
  saved cards and progress appear there too.
- Admin panel: https://atlas-api.wajdizaghouani.com/_/ (users, progress rows, backups).
  If the certificate is not ready right after the DNS change, wait a few minutes or
  restart only this app in Coolify.

## Later changes

Coolify does not get push events from a public repository: after a change in this folder,
press Redeploy. Website changes need nothing (GitHub Pages).
Off-site copy of backups: in the admin panel, Settings > Backups > S3 (the Backblaze B2
bucket used for MARSAD can take it).

## Home Tasks (household app)

The same server also runs the private household app (/sites/household, not listed on /sites).
Setup, the `HH_OWNER_EMAILS` variable, backups and tests: see HOUSEHOLD.md.

## Math Prep

The same server runs the private maths prep page (/sites/math-prep): parent sign-in with an Atlas account, student PIN, progress report. See MATHPREP.md.
