/// <reference path="../pb_data/types.d.ts" />
// Progress collections for 13 more Atlas sites (same users, one row per user per site).
const NAMES = ["media_literacy_progress", "communication_progress", "linguistics_progress", "philosophy_progress", "logic_progress", "neuroscience_progress", "computer_science_progress", "data_statistics_progress", "economy_progress", "science_progress", "muscles_anatomy_progress", "exercise_science_progress", "sleep_training_progress"];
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
