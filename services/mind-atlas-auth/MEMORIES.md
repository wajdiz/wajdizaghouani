# Memory Lane (/sites/memories)

A private, year-by-year archive for each Atlas account. Page: `sites/memories/index.html`.
Server parts: `pb_migrations/1766500000_memories.js`, `pb_hooks/memories.pb.js`, `pb_hooks/memories_lib.js`.

## What is stored
- `memories_items`: one record per memory. Kinds: photo, video, audio, link, note, scan, object (keepsake), person.
  `user` is whose year it belongs to, `by` is who added it. Files are protected: they open only with a
  short-lived file token of someone allowed to see the record.
- `memories_rooms`: a year its owner opened to friends. Holds a random invite code and the members.
  Reached only through `/api/memories/rooms*`; friends get names, never emails or the code.
- `memories_progress`: the small settings row (birth year) synced by `atlas-account.js`.
- `memories_kin` (`pb_migrations/1766600000_memories_kin.js`): the family tree. One record per relative with an
  optional photo, birth and death year, and links to parents and partners inside the same owner's tree.

## Done in the page, nothing stored on this server
- Import: files from the device, a whole folder, or an export zip (Google Takeout, Facebook, Instagram,
  WhatsApp). The zip is read in the browser with `sites/memories/fflate.min.js`; each file is dated from the
  export's .json sidecars, then EXIF, then the file or folder name.
- "The world in <year>": the Events section of the English Wikipedia article for that year, fetched from
  the Wikipedia API by the visitor's browser when they open the section, shown with attribution.
- Links: YouTube (videos and playlists), Spotify, SoundCloud, Apple Music, Vimeo, Dailymotion and Google Drive
  files play in an embedded player; other links open in a new tab.

## Who can see what
- Only the owner sees a year, until they create an invite link for that year.
- A friend who opens the link and signs in sees everything in that one year and can add to it.
  They can edit or delete only what they added. The owner can delete anything in their years.
- Removing a friend or stopping the sharing ends their access. What they added stays in the room.

## Storage limits (Coolify variables, all optional)
| Variable | Default | Meaning |
|---|---|---|
| `MEM_QUOTA_MB` | 500 | per account, counted on what that account uploaded |
| `MEM_VIP_EMAILS` | owner emails | accounts with the larger limit |
| `MEM_VIP_QUOTA_MB` | 5120 | their limit |
| `MEM_TOTAL_MB` | 10240 | all accounts together |

One file can be up to 100 MB. The nightly PocketBase backup (`settings.pb.js`, 14 copies kept) includes
these files, so the disk needs room for the total limit many times over. Check free disk before raising limits.

## Tests
`PB=/path/to/pocketbase sh tests/memories/run.sh` starts a throwaway server and checks privacy between
accounts, friend rooms, file rules and the storage limit.
