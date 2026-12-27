/// <reference path="../pb_data/types.d.ts" />
// Memory Lane (/sites/memories): a private, year-by-year archive for each account.
//   memories_progress: small settings row synced by atlas-account.js (birth year).
//   memories_items:    one record per memory (photo, video, voice recording, link, note, scan, keepsake or person).
//                      "user" is whose year it belongs to, "by" is who added it (the owner or an invited friend).
//   memories_rooms:    a year the owner opened to friends through an invite link; only reached through /api/memories/rooms.
// Files are "protected": they open only with a short-lived token of their owner.
// Wrapped in try/catch so a problem here can never stop the server from starting.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  try {
    try { app.findCollectionByNameOrId("memories_progress"); } catch (e) {
      app.save(new Collection({
        type: "base", name: "memories_progress",
        listRule: "user = @request.auth.id", viewRule: "user = @request.auth.id",
        createRule: "@request.auth.id != '' && user = @request.auth.id",
        updateRule: "user = @request.auth.id && @request.body.user:isset = false",
        deleteRule: "user = @request.auth.id",
        fields: [
          { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
          { name: "data", type: "json", maxSize: 200000 },
          { name: "created", type: "autodate", onCreate: true, onUpdate: false },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
        indexes: ["CREATE UNIQUE INDEX idx_memories_progress_user ON memories_progress (user)"],
      }));
    }
  } catch (e) { console.log("memories_progress: skipped: " + e); }
  try {
    try { app.findCollectionByNameOrId("memories_rooms"); } catch (e) {
      app.save(new Collection({
        type: "base", name: "memories_rooms",
        listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
        fields: [
          { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
          { name: "year", type: "number", required: true, onlyInt: true, min: 1900, max: 2200 },
          { name: "code", type: "text", required: true, max: 40 },
          { name: "members", type: "relation", collectionId: users.id, maxSelect: 60, cascadeDelete: false },
          { name: "created", type: "autodate", onCreate: true, onUpdate: false },
        ],
        indexes: [
          "CREATE UNIQUE INDEX idx_memories_rooms_owner_year ON memories_rooms (owner, year)",
          "CREATE UNIQUE INDEX idx_memories_rooms_code ON memories_rooms (code)",
        ],
      }));
    }
  } catch (e) { console.log("memories_rooms: skipped: " + e); }
  try {
    try { app.findCollectionByNameOrId("memories_items"); } catch (e) {
      const media = [
        "image/jpeg", "image/png", "image/webp", "image/gif",
        "video/mp4", "video/quicktime", "video/webm", "video/x-m4v",
        "audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac", "audio/ogg", "application/ogg",
        "audio/wav", "audio/x-wav", "audio/wave", "audio/webm", "application/pdf",
      ];
      // the owner, or a friend who was invited into that year's room (?= keeps the three checks on the same room;
      // tests/memories checks that a friend of one year cannot open another)
      const canSee = "user = @request.auth.id || (@collection.memories_rooms.owner ?= user && @collection.memories_rooms.year ?= year && @collection.memories_rooms.members.id ?= @request.auth.id)";
      app.save(new Collection({
        type: "base", name: "memories_items",
        listRule: canSee, viewRule: canSee,
        // pb_hooks/memories.pb.js then checks that "user" is the sender or someone who invited the sender into that year
        createRule: "@request.auth.id != '' && by = @request.auth.id",
        // whoever added it can edit its text later; the files, their size, the owner and the author cannot change
        updateRule: "by = @request.auth.id && @request.body.user:isset = false && @request.body.by:isset = false && @request.body.size:isset = false && @request.body.kind:isset = false",
        deleteRule: "user = @request.auth.id || by = @request.auth.id",
        fields: [
          { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
          { name: "by", type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
          { name: "year", type: "number", required: true, onlyInt: true, min: 1900, max: 2200 },
          { name: "date", type: "text", max: 10 },           // "", "YYYY-MM" or "YYYY-MM-DD"
          { name: "kind", type: "text", required: true, max: 10 }, // photo | video | audio | link | note | scan | object | person
          { name: "title", type: "text", max: 200 },
          { name: "note", type: "text", max: 6000 },
          { name: "url", type: "text", max: 2000 },
          { name: "file", type: "file", maxSelect: 1, maxSize: 104857600, protected: true, mimeTypes: media },
          { name: "thumb", type: "file", maxSelect: 1, maxSize: 1048576, protected: true, mimeTypes: ["image/jpeg"] },
          { name: "size", type: "number", onlyInt: true, min: 0 },
          { name: "created", type: "autodate", onCreate: true, onUpdate: false },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
        indexes: ["CREATE INDEX idx_memories_items_user_year ON memories_items (user, year)"],
      }));
    }
  } catch (e) { console.log("memories_items: skipped: " + e); }
}, (app) => {
  for (const n of ["memories_items", "memories_rooms", "memories_progress"]) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (e) {} }
});
