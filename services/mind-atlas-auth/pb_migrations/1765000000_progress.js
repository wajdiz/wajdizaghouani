/// <reference path="../pb_data/types.d.ts" />
// One row per user with that user's Mind Atlas progress (same bundle as "Export progress").
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const progress = new Collection({
    type: "base",
    name: "progress",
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
    indexes: ["CREATE UNIQUE INDEX idx_progress_user ON progress (user)"],
  });
  app.save(progress);

  // People may delete their own account (their progress goes with it).
  users.deleteRule = "id = @request.auth.id";
  app.save(users);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("progress"));
});
