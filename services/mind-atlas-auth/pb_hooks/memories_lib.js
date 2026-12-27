/// <reference path="../pb_data/types.d.ts" />
// Memory Lane rules. Storage limits come from Coolify variables (all optional):
//   MEM_QUOTA_MB      storage per account, default 500, counted on what that account uploaded
//   MEM_VIP_EMAILS    accounts with the larger limit, comma separated
//   MEM_VIP_QUOTA_MB  their limit, default 5120 (5 GB)
//   MEM_TOTAL_MB      limit for all accounts together, default 10240 (10 GB)
// Keep the total modest: the nightly server backup (settings.pb.js) copies these files too, once per kept backup.
const COL = "memories_items", ROOMS = "memories_rooms";
const KINDS = ["photo", "video", "audio", "link", "note", "scan", "object", "person"];
const NEEDS_FILE = ["photo", "video", "audio", "scan"], NO_FILE = ["link", "note"], NEEDS_TITLE = ["object", "person"];
const MB = 1024 * 1024, MAX_MEMBERS = 50;
const num = (name, d) => { const v = parseInt($os.getenv(name) || "", 10); return v > 0 ? v : d; };

function quotaFor(auth) {
  const vip = ($os.getenv("MEM_VIP_EMAILS") || "wajdiz@gmail.com,wajdi.zaghouani@northwestern.edu,anissa.jrad@gmail.com")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const email = String(auth.email() || "").toLowerCase();
  return (vip.indexOf(email) >= 0 ? num("MEM_VIP_QUOTA_MB", 5120) : num("MEM_QUOTA_MB", 500)) * MB;
}
function sum(app, where, params) {
  const row = new DynamicModel({ total: 0, n: 0 });
  app.db().newQuery("SELECT COALESCE(SUM(size),0) AS total, COUNT(*) AS n FROM " + COL + (where ? " WHERE " + where : "")).bind(params || {}).one(row);
  return { bytes: row.total, count: row.n };
}
function fileSize(record, field) {
  let total = 0;
  const files = record.getUnsavedFiles(field) || [];
  for (let i = 0; i < files.length; i++) total += files[i].size;
  return total;
}
function findRoom(app, owner, year) {
  try { return app.findFirstRecordByFilter(ROOMS, "owner = {:o} && year = {:y}", { o: owner, y: year }); } catch (e) { return null; }
}
function isMember(app, owner, year, userId) {
  const room = findRoom(app, owner, year);
  return !!room && room.getStringSlice("members").indexOf(userId) >= 0;
}
function nameOf(app, id) {
  try { const u = app.findRecordById("users", id); return u.getString("name") || "A friend"; } catch (e) { return "Someone"; }
}
function people(app, room) {
  const ids = [room.getString("owner")].concat(room.getStringSlice("members"));
  return ids.map((id) => ({ id: id, name: nameOf(app, id) }));
}
function checkText(record) {
  const year = record.getInt("year"), now = new Date().getFullYear();
  if (year < 1900 || year > now + 1) throw new BadRequestError("Choose a year between 1900 and " + (now + 1) + ".");
  const date = record.getString("date");
  if (date) {
    const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(date);
    if (!m || +m[1] !== year || +m[2] < 1 || +m[2] > 12 || (m[3] && (+m[3] < 1 || +m[3] > 31))) throw new BadRequestError("The date does not match the year.");
  }
  const url = record.getString("url");
  if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw new BadRequestError("A link has to start with http:// or https://");
  const kind = record.getString("kind");
  if (kind === "link" && !url) throw new BadRequestError("The link is missing.");
  if (kind === "note" && !record.getString("note") && !record.getString("title")) throw new BadRequestError("Write something first.");
  if (NEEDS_TITLE.indexOf(kind) >= 0 && !record.getString("title")) throw new BadRequestError("Give it a name.");
}
function yearOf(e) {
  const y = parseInt((e.requestInfo().body || {}).year, 10), now = new Date().getFullYear();
  if (!(y >= 1900 && y <= now + 1)) throw new BadRequestError("Choose a year between 1900 and " + (now + 1) + ".");
  return y;
}

module.exports = {
  beforeCreate(e) {
    const r = e.record, auth = e.auth;
    if (!auth) throw new UnauthorizedError("Sign in first.");
    const kind = r.getString("kind"), owner = r.getString("user");
    if (KINDS.indexOf(kind) < 0) throw new BadRequestError("Unknown kind of memory.");
    if (r.getString("by") !== auth.id) throw new BadRequestError("Sign in again.");
    checkText(r);
    if (owner !== auth.id && !isMember(e.app, owner, r.getInt("year"), auth.id)) throw new ForbiddenError("You are not invited to this year.");
    const size = fileSize(r, "file") + fileSize(r, "thumb");
    const hasFile = fileSize(r, "file") > 0;
    if (NEEDS_FILE.indexOf(kind) >= 0 && !hasFile) throw new BadRequestError("The file is missing.");
    if (NO_FILE.indexOf(kind) >= 0 && size > 0) throw new BadRequestError("This kind of memory has no file.");
    if (kind !== "link") r.set("url", "");
    r.set("size", size);
    if (size > 0) {
      const mine = sum(e.app, "by = {:u}", { u: auth.id }).bytes, quota = quotaFor(auth);
      if (mine + size > quota) throw new BadRequestError("Your storage is full (" + Math.round(quota / MB) + " MB). Remove something, or save long videos as a link.");
      if (sum(e.app).bytes + size > num("MEM_TOTAL_MB", 10240) * MB) throw new BadRequestError("The server storage for memories is full. Please tell the site owner.");
    }
  },
  beforeUpdate(e) {
    const r = e.record, before = r.original(), auth = e.auth;
    if (fileSize(r, "file") + fileSize(r, "thumb") > 0) throw new BadRequestError("A file cannot be replaced. Delete the memory and add it again.");
    if (r.getString("file") !== before.getString("file") || r.getString("thumb") !== before.getString("thumb")) throw new BadRequestError("A file cannot be changed.");
    checkText(r);
    if (auth && r.getString("user") !== auth.id) {
      if (r.getInt("year") !== before.getInt("year")) throw new BadRequestError("Only the owner of the room can move things to another year.");
      if (!isMember(e.app, r.getString("user"), r.getInt("year"), auth.id)) throw new ForbiddenError("You are no longer invited to this year.");
    }
  },
  // ----- family tree -----
  checkKin(e, isNew) {
    const r = e.record, owner = r.getString("user"), now = new Date().getFullYear();
    if (isNew) {
      const n = new DynamicModel({ n: 0 });
      e.app.db().newQuery("SELECT COUNT(*) AS n FROM memories_kin WHERE user = {:u}").bind({ u: owner }).one(n);
      if (n.n >= 600) throw new BadRequestError("The family tree is full (600 people).");
    }
    const born = r.getInt("born"), died = r.getInt("died");
    for (const y of [born, died]) if (y && (y < 1000 || y > now + 1)) throw new BadRequestError("Enter a year, for example 1950.");
    if (born && died && died < born) throw new BadRequestError("The year of death is before the year of birth.");
    const parents = r.getStringSlice("parents"), partners = r.getStringSlice("partners");
    for (const id of parents.concat(partners)) {
      if (id === r.id) throw new BadRequestError("A person cannot be linked to themselves.");
      let other;
      try { other = e.app.findRecordById("memories_kin", id); } catch (err) { throw new BadRequestError("That relative no longer exists."); }
      if (other.getString("user") !== owner) throw new ForbiddenError("That relative is not in your tree.");
    }
    if (!isNew && parents.length) { // a person cannot be their own ancestor
      const seen = {}; let level = parents.slice();
      for (let depth = 0; level.length && depth < 60; depth++) {
        const next = [];
        for (const id of level) {
          if (id === r.id) throw new BadRequestError("That would make this person their own ancestor.");
          if (seen[id]) continue; seen[id] = true;
          try { next.push.apply(next, e.app.findRecordById("memories_kin", id).getStringSlice("parents")); } catch (err) {}
        }
        level = next;
      }
    }
  },
  usage(e) {
    const mine = sum(e.app, "by = {:u}", { u: e.auth.id });
    return e.json(200, { used: mine.bytes, count: mine.count, quota: quotaFor(e.auth), maxFile: 104857600 });
  },

  // ----- year rooms shared with friends -----
  rooms(e) {
    const me = e.auth.id, app = e.app;
    const mine = app.findRecordsByFilter(ROOMS, "owner = {:u}", "-year", 300, 0, { u: me })
      .map((r) => ({ year: r.getInt("year"), code: r.getString("code"), people: people(app, r) }));
    const joined = app.findRecordsByFilter(ROOMS, "members.id ?= {:u}", "-year", 300, 0, { u: me })
      .map((r) => ({ owner: r.getString("owner"), ownerName: nameOf(app, r.getString("owner")), year: r.getInt("year"), people: people(app, r) }));
    return e.json(200, { mine: mine, joined: joined });
  },
  share(e) {
    const year = yearOf(e);
    let room = findRoom(e.app, e.auth.id, year);
    if (!room) {
      room = new Record(e.app.findCollectionByNameOrId(ROOMS));
      room.set("owner", e.auth.id); room.set("year", year); room.set("code", $security.randomString(24));
      e.app.save(room);
    }
    return e.json(200, { year: year, code: room.getString("code"), people: people(e.app, room) });
  },
  unshare(e) {
    const room = findRoom(e.app, e.auth.id, yearOf(e));
    if (room) e.app.delete(room);
    return e.json(200, { ok: true });
  },
  removeMember(e) {
    const room = findRoom(e.app, e.auth.id, yearOf(e)), who = String((e.requestInfo().body || {}).member || "");
    if (!room) throw new NotFoundError("This year is not shared.");
    room.set("members", room.getStringSlice("members").filter((id) => id !== who));
    e.app.save(room);
    return e.json(200, { year: room.getInt("year"), code: room.getString("code"), people: people(e.app, room) });
  },
  leave(e) {
    const owner = String((e.requestInfo().body || {}).owner || ""), room = findRoom(e.app, owner, yearOf(e));
    if (room) { room.set("members", room.getStringSlice("members").filter((id) => id !== e.auth.id)); e.app.save(room); }
    return e.json(200, { ok: true });
  },
  join(e) {
    const code = String((e.requestInfo().body || {}).code || "");
    if (!/^[A-Za-z0-9]{16,40}$/.test(code)) throw new BadRequestError("This invite link is not complete.");
    let room;
    try { room = e.app.findFirstRecordByFilter(ROOMS, "code = {:c}", { c: code }); } catch (err) { throw new NotFoundError("This invite link no longer works. Ask your friend for a new one."); }
    const owner = room.getString("owner"), members = room.getStringSlice("members");
    if (owner !== e.auth.id && members.indexOf(e.auth.id) < 0) {
      if (members.length >= MAX_MEMBERS) throw new BadRequestError("This room is full.");
      members.push(e.auth.id); room.set("members", members); e.app.save(room);
    }
    return e.json(200, { owner: owner, ownerName: nameOf(e.app, owner), year: room.getInt("year"), own: owner === e.auth.id });
  },
};
