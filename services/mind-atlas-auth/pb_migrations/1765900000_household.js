/// <reference path="../pb_data/types.d.ts" />
// Household tasks app (/sites/household). Private: every rule is null, so these
// collections are reachable only through the /api/hh/* routes in pb_hooks/household.pb.js,
// which check household membership and role on every request. Same "users" accounts as
// the Atlas sites. Nothing here changes any existing collection.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const T = (name, extra) => Object.assign({ name, type: "text", max: 5000 }, extra || {});
  const J = (name) => ({ name, type: "json", maxSize: 2000000 });
  const N = (name) => ({ name, type: "number" });
  const B = (name) => ({ name, type: "bool" });
  const D = (name) => ({ name, type: "date" });
  const stamps = [
    { name: "created", type: "autodate", onCreate: true, onUpdate: false },
    { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
  ];
  const make = (name, fields, indexes, hhRel) => {
    try { app.findCollectionByNameOrId(name); return null; } catch (e) {}
    const f = [];
    if (hhRel) f.push({ name: "household", type: "relation", required: true, collectionId: hhRel.id, maxSelect: 1, cascadeDelete: true });
    const c = new Collection({
      type: "base", name,
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: f.concat(fields, stamps), indexes: indexes || [],
    });
    app.save(c);
    return c;
  };

  const hh = make("hh_households", [T("name", { required: true, max: 120 }), T("tz", { max: 60 }), N("tz_offset"),
    J("settings"), J("rules"), T("start_date", { max: 10 }), T("seed_digest", { max: 40 }), T("created_by", { max: 40 })], []) ||
    app.findCollectionByNameOrId("hh_households");

  make("hh_members", [
    { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
    T("role", { required: true, max: 20 }), T("display_name", { max: 80 }), B("active"), T("created_by", { max: 40 }),
  ], ["CREATE UNIQUE INDEX idx_hh_members_hu ON hh_members (household, user)"], hh);

  make("hh_invites", [T("code_hash", { max: 100 }), T("role", { max: 20 }), T("display_name", { max: 80 }), D("expires"),
    T("used_by", { max: 40 }), D("used_at"), B("revoked"), T("created_by", { max: 40 })],
    ["CREATE UNIQUE INDEX idx_hh_invites_code ON hh_invites (code_hash)"], hh);

  const tpl = make("hh_templates", [T("code", { max: 60 }), T("title", { max: 300 }), T("source_text", { max: 2000 }), T("area", { max: 60 }),
    T("category", { max: 60 }), T("frequency", { max: 30 }), N("weekday"), N("week_of_month"), N("interval_cycles"),
    J("steps"), J("safety"), J("rule_refs"), T("priority", { max: 20 }), B("requires_photo"), B("active"),
    T("source_file", { max: 120 }), N("sort"), N("version"), T("active_from", { max: 10 }), T("edited_by", { max: 40 })],
    ["CREATE INDEX idx_hh_tpl_hh ON hh_templates (household)"], hh) || app.findCollectionByNameOrId("hh_templates");

  make("hh_template_versions", [
    { name: "template", type: "relation", required: true, collectionId: tpl.id, maxSelect: 1, cascadeDelete: true },
    N("version"), J("snapshot"), T("changed_by", { max: 40 }), T("reason", { max: 300 }),
  ], [], hh);

  make("hh_occurrences", [T("template", { max: 40 }), T("kind", { max: 20 }), T("title", { max: 300 }), J("steps"),
    T("due_date", { max: 10 }), T("window_start", { max: 10 }), N("cycle_week"), T("status", { max: 20 }), T("priority", { max: 20 }),
    T("assigned", { max: 40 }), T("done_by", { max: 40 }), D("done_at"), T("done_note", { max: 1000 }),
    T("verify_result", { max: 20 }), T("verifier", { max: 40 }), D("verified_at"), T("verify_note", { max: 1000 }),
    T("parent", { max: 40 }), T("followup", { max: 40 }), T("moved_to", { max: 40 }), T("help_reply", { max: 1000 }),
    T("skip_reason", { max: 500 }), T("photo", { max: 40 }), T("created_by", { max: 40 })],
    ["CREATE INDEX idx_hh_occ_date ON hh_occurrences (household, due_date)",
     "CREATE UNIQUE INDEX idx_hh_occ_routine ON hh_occurrences (template, due_date) WHERE kind = 'routine'"], hh);

  make("hh_events", [T("subject_type", { max: 30 }), T("subject_id", { max: 40 }), T("action", { max: 40 }),
    T("from_status", { max: 30 }), T("to_status", { max: 30 }), T("note", { max: 2000 }), T("actor", { max: 40 }),
    T("actor_name", { max: 80 }), T("client_id", { max: 80 }), T("photo", { max: 40 }), J("data")],
    ["CREATE INDEX idx_hh_ev_subject ON hh_events (subject_id)",
     "CREATE INDEX idx_hh_ev_hh ON hh_events (household, created)",
     "CREATE UNIQUE INDEX idx_hh_ev_client ON hh_events (household, client_id) WHERE client_id != ''"], hh);

  make("hh_photos", [T("linked_type", { max: 30 }), T("linked_id", { max: 40 }),
    { name: "file", type: "file", maxSelect: 1, maxSize: 6291456, protected: true,
      mimeTypes: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] },
    T("created_by", { max: 40 })], [], hh);

  make("hh_shopping", [T("item", { max: 120 }), T("item_key", { max: 120 }), T("quantity", { max: 60 }), T("urgency", { max: 20 }),
    T("status", { max: 20 }), T("note", { max: 500 }), T("requested_by", { max: 40 }), T("requested_name", { max: 80 }),
    T("photo", { max: 40 }), T("reply", { max: 500 }), N("times_asked")], [], hh);

  make("hh_food", [T("item", { max: 120 }), T("issue", { max: 30 }), T("note", { max: 500 }), T("status", { max: 20 }),
    T("reported_by", { max: 40 }), T("reported_name", { max: 80 }), T("photo", { max: 40 }), T("reply", { max: 500 })], [], hh);

  make("hh_vendors", [T("name", { max: 120 }), T("phone", { max: 40 }), T("trade", { max: 80 }), T("notes", { max: 500 }), B("active")], [], hh);

  make("hh_repairs", [T("room", { max: 80 }), T("description", { max: 1000 }), T("urgency", { max: 20 }), T("status", { max: 30 }),
    T("vendor", { max: 40 }), T("visit_at", { max: 30 }), T("next_followup_at", { max: 10 }), T("outcome", { max: 1000 }),
    T("reported_by", { max: 40 }), T("reported_name", { max: 80 }), T("photo", { max: 40 }), T("approved_by", { max: 40 }),
    D("closed_at")], [], hh);

  make("hh_shifts", [T("date", { max: 10 }), T("user", { max: 40 }), T("user_name", { max: 80 }), T("note", { max: 1000 }), J("summary")],
    ["CREATE UNIQUE INDEX idx_hh_shift ON hh_shifts (household, date, user)"], hh);
}, (app) => {
  for (const n of ["hh_shifts", "hh_repairs", "hh_vendors", "hh_food", "hh_shopping", "hh_photos", "hh_events",
    "hh_occurrences", "hh_template_versions", "hh_templates", "hh_invites", "hh_members", "hh_households"]) {
    try { app.delete(app.findCollectionByNameOrId(n)); } catch (e) {}
  }
});
