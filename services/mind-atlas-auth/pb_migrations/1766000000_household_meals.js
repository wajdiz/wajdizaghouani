/// <reference path="../pb_data/types.d.ts" />
// Home Tasks cooking menu: recipes from Dorm Kitchen Atlas planned for a weekday (every week)
// or one date, for breakfast, lunch, dinner or snack. Closed rules: reached only via /api/hh/*.
migrate((app) => {
  const hh = app.findCollectionByNameOrId("hh_households");
  try { app.findCollectionByNameOrId("hh_meals"); } catch (e) {
    const T = (name, max) => ({ name, type: "text", max: max || 300 });
    app.save(new Collection({
      type: "base", name: "hh_meals",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: "household", type: "relation", required: true, collectionId: hh.id, maxSelect: 1, cascadeDelete: true },
        { name: "weekday", type: "number" }, T("date", 10), T("meal", 20),
        { name: "recipe_id", type: "number" }, T("recipe_name", 200), { name: "recipe", type: "json", maxSize: 200000 },
        { name: "servings", type: "number" }, T("note", 500), { name: "active", type: "bool" }, T("active_from", 10), T("created_by", 40),
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE INDEX idx_hh_meals_hh ON hh_meals (household)"],
    }));
  }
  const occ = app.findCollectionByNameOrId("hh_occurrences");
  occ.addIndex("idx_hh_occ_meal", true, "template, due_date", "kind = 'meal'");
  app.save(occ);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("hh_meals")); } catch (e) {}
});
