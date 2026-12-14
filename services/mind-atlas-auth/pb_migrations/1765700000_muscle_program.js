/// <reference path="../pb_data/types.d.ts" />
// Progress collection for the Muscle Program training log.
const NAMES = ["muscle_program_progress"];
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  for (const name of NAMES) {
    try { app.findCollectionByNameOrId(name); continue; } catch (e) {}
    const c = new Collection({
      type: "base", name,
      listRule: "user = @request.auth.id", viewRule: "user = @request.auth.id",
      createRule: "@request.auth.id != '' && user = @request.auth.id",
      updateRule: "user = @request.auth.id && @request.body.user:isset = false",
      deleteRule: "user = @request.auth.id",
      fields: [
        { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "data", type: "json", maxSize: 5000000 },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_" + name + "_user ON " + name + " (user)"],
    });
    app.save(c);
  }
}, (app) => {
  for (const name of NAMES) { try { app.delete(app.findCollectionByNameOrId(name)); } catch (e) {} }
});
