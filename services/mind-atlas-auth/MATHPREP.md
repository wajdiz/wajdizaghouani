# Math Prep (/sites/math-prep)

Maths preps for a student, with a parent view of what was done. Private family page: `noindex`, not listed on /sites.
Page: `sites/math-prep/` (index.html, app.js, quizzes/). Server: `pb_migrations/1766700000_math_prep.js`,
`pb_hooks/mathprep.pb.js`, `pb_hooks/mathprep_lib.js`.

## Sign-in
- Parent: any confirmed Atlas account (same sign-in as the other sites, localStorage key `mind-atlas-auth`).
- Student: a 6-digit PIN the parent makes in the parent view (shown once; only a keyed hash is stored, optional env
  `MP_PIN_SECRET`). Behind it is a users record with a made-up address (`st-...@pin.math-prep.invalid`). The student's
  session is kept under its own key (`math-prep-student`), so parent and student can both be signed in on one computer.
- 5 wrong PINs from one address = wait 15 minutes; 30 wrong in an hour (anyone) = PIN sign-in paused 1 hour.

## What is stored
- `mp_students`: name, grade, the student's sign-in, the parents who may see them (up to 6), PIN hash.
- `mp_progress`: one row per student and prep. `data.items` has one entry per question (`w0`.. warm-up, `p0`.. paper):
  every choice tried with its time, help steps opened before answering, whether the full worked answer was opened
  before answering (`shown`, `peek`), whether it was only marked "learned" (`marked`), plus active seconds and last activity.
- Both collections are closed; everything goes through `/api/mp/*`. Removing a student deletes their sign-in and progress.

## Adding a prep
Copy `sites/math-prep/quizzes/g10-quadratics.js`, give it a new `id` and content, and add one `<script>` line for it in
`sites/math-prep/index.html`. No server change and no redeploy: the server stores progress under the prep's id.
Answer choices are shuffled per student in the page, so the order in the file does not matter.

## Tests
`PB=/path/to/pocketbase sh tests/mathprep/run.sh` (PIN sign-in, saving, parent report data, privacy between families, sharing).
