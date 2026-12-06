/// <reference path="../pb_data/types.d.ts" />
// Healthy Living Atlas uses the same accounts as Mind Atlas and Society Atlas (the "users" collection).
// Its progress lives in its own collection, one row per user, so the sites
// never overwrite each other's data. Deleting an account deletes its rows on every site.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const col = new Collection({
    type: "base",
    name: "health_progress",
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
    indexes: ["CREATE UNIQUE INDEX idx_health_progress_user ON health_progress (user)"],
  });
  app.save(col);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("health_progress"));
});
