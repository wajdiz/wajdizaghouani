/// <reference path="../pb_data/types.d.ts" />
// Home Tasks: the family's own recipes (with photos), private to the household. Closed rules: reached only via /api/hh/*.
migrate((app) => {
  const hh = app.findCollectionByNameOrId("hh_households");
  try { app.findCollectionByNameOrId("hh_recipes"); } catch (e) {
    const T = (name, max) => ({ name, type: "text", max: max || 300 });
    app.save(new Collection({
      type: "base", name: "hh_recipes",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: "household", type: "relation", required: true, collectionId: hh.id, maxSelect: 1, cascadeDelete: true },
        T("name", 200), T("tl_name", 200), T("meal", 20), { name: "base", type: "number" }, { name: "time", type: "number" },
        { name: "ingredients", type: "json", maxSize: 100000 }, { name: "steps", type: "json", maxSize: 100000 }, { name: "tl_steps", type: "json", maxSize: 100000 },
        T("note", 3000), T("tl_note", 3000), T("source", 300),
        { name: "photos", type: "file", maxSelect: 12, maxSize: 8388608, protected: true, mimeTypes: ["image/jpeg", "image/png", "image/webp"] },
        { name: "active", type: "bool" }, T("created_by", 40),
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE INDEX idx_hh_recipes_hh ON hh_recipes (household)"],
    }));
  }
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("hh_recipes")); } catch (e) {}
});
