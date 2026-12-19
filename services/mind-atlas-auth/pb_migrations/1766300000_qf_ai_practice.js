/// <reference path="../pb_data/types.d.ts" />
// QF "AI in Practice" workshop site (wajdizaghouani.com/sites/ai-in-practice).
// Same accounts as the other Atlas sites (the "users" collection).
// qf_ai_practice_progress: one row per user, owner-only, like ai_progress.
// qf_ai_practice_votes: one vote per user per poll (unique index). Participants can create
// their own vote but cannot read any votes; totals are read by the superuser in the admin panel.
const exists = (app, name) => { try { app.findCollectionByNameOrId(name); return true; } catch (e) { return false; } };

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");

  if (!exists(app, "qf_ai_practice_progress")) {
    const progress = new Collection({
      type: "base",
      name: "qf_ai_practice_progress",
      listRule: "user = @request.auth.id",
      viewRule: "user = @request.auth.id",
      createRule: "@request.auth.id != '' && user = @request.auth.id",
      updateRule: "user = @request.auth.id && @request.body.user:isset = false",
      deleteRule: "user = @request.auth.id",
      fields: [
        { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "data", type: "json", maxSize: 2000000 },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_qf_ai_practice_progress_user ON qf_ai_practice_progress (user)"],
    });
    app.save(progress);
  }

  if (!exists(app, "qf_ai_practice_votes")) {
    const votes = new Collection({
      type: "base",
      name: "qf_ai_practice_votes",
      listRule: null,
      viewRule: null,
      createRule: "@request.auth.id != '' && user = @request.auth.id",
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "poll", type: "text", required: true, min: 1, max: 60 },
        { name: "choice", type: "number", required: true, min: 0, max: 10, onlyInt: true },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_qf_ai_practice_votes_user_poll ON qf_ai_practice_votes (user, poll)"],
    });
    app.save(votes);
  }
}, (app) => {
  for (const name of ["qf_ai_practice_votes", "qf_ai_practice_progress"]) {
    try { app.delete(app.findCollectionByNameOrId(name)); } catch (e) {}
  }
});
