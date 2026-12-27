/// <reference path="../pb_data/types.d.ts" />
// Memory Lane family tree: one record per relative, private to its owner.
// "parents" and "partners" point to other records of the same owner (checked in pb_hooks/memories_lib.js).
// Wrapped in try/catch so a problem here can never stop the server from starting.
migrate((app) => {
  try {
    try { app.findCollectionByNameOrId("memories_kin"); return; } catch (e) {}
    const users = app.findCollectionByNameOrId("users");
    const kin = new Collection({
      type: "base", name: "memories_kin",
      listRule: "user = @request.auth.id", viewRule: "user = @request.auth.id",
      createRule: "@request.auth.id != '' && user = @request.auth.id",
      updateRule: "user = @request.auth.id && @request.body.user:isset = false",
      deleteRule: "user = @request.auth.id",
      fields: [
        { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "name", type: "text", required: true, max: 120 },
        { name: "born", type: "number", onlyInt: true, min: 0, max: 2200 },   // year, 0 when unknown
        { name: "died", type: "number", onlyInt: true, min: 0, max: 2200 },
        { name: "note", type: "text", max: 3000 },
        { name: "me", type: "bool" },
        { name: "photo", type: "file", maxSelect: 1, maxSize: 4194304, protected: true, mimeTypes: ["image/jpeg"] },
        { name: "thumb", type: "file", maxSelect: 1, maxSize: 1048576, protected: true, mimeTypes: ["image/jpeg"] },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE INDEX idx_memories_kin_user ON memories_kin (user)"],
    });
    app.save(kin);
    // the links between relatives point back into this same collection, so they are added once it exists
    const saved = app.findCollectionByNameOrId("memories_kin");
    saved.fields.add(new RelationField({ name: "parents", collectionId: saved.id, maxSelect: 2, cascadeDelete: false }));
    saved.fields.add(new RelationField({ name: "partners", collectionId: saved.id, maxSelect: 8, cascadeDelete: false }));
    app.save(saved);
  } catch (e) { console.log("memories_kin: skipped: " + e); }
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("memories_kin")); } catch (e) {}
});
