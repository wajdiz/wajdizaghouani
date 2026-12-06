/// <reference path="../pb_data/types.d.ts" />
// Society Atlas uses the same accounts as Mind Atlas (the "users" collection).
// Its progress lives in its own collection, one row per user, so the two sites
// never overwrite each other's data. Deleting an account deletes both rows.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const col = new Collection({
    type: "base",
    name: "society_progress",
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
    indexes: ["CREATE UNIQUE INDEX idx_society_progress_user ON society_progress (user)"],
  });
  app.save(col);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("society_progress"));
});
