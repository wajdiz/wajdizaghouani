/// <reference path="../pb_data/types.d.ts" />
// Progress photos for the Muscle Program site. One record per photo (date + view), owner-only,
// and the file is "protected": it can only be opened with a short-lived token of its owner.
// Wrapped in try/catch so a problem here can never stop the server from starting.
migrate((app) => {
  try {
    const users = app.findCollectionByNameOrId("users");
    const photos = new Collection({
      type: "base",
      name: "muscle_program_photos",
      listRule: "user = @request.auth.id",
      viewRule: "user = @request.auth.id",
      createRule: "@request.auth.id != '' && user = @request.auth.id",
      updateRule: null,
      deleteRule: "user = @request.auth.id",
      fields: [
        { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
        { name: "date", type: "text", required: true, max: 10 },
        { name: "view", type: "text", required: true, max: 10 },
        { name: "photo", type: "file", required: true, maxSelect: 1, maxSize: 4194304, protected: true, mimeTypes: ["image/jpeg"] },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      ],
      indexes: ["CREATE INDEX idx_mpp_user_date ON muscle_program_photos (user, date)"],
    });
    app.save(photos);
  } catch (e) { console.log("muscle_program_photos: skipped: " + e); }
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("muscle_program_photos")); } catch (e) {}
});
