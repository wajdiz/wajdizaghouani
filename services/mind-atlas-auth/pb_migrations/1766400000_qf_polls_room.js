/// <reference path="../pb_data/types.d.ts" />
// QF "AI in Practice": the instructor's current poll (one row). Written only by the superuser
// through the qf-ai-practice poll control route. Readable by everyone through the same route.
const existsCol = (app, name) => { try { app.findCollectionByNameOrId(name); return true; } catch (e) { return false; } };

migrate((app) => {
  if (existsCol(app, "qf_ai_practice_room")) return;
  const room = new Collection({
    type: "base",
    name: "qf_ai_practice_room",
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "poll", type: "text", max: 60 },
      { name: "active", type: "bool" },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
  });
  app.save(room);
  const rec = new Record(room);
  rec.set("poll", "");
  rec.set("active", false);
  app.save(rec);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("qf_ai_practice_room")); } catch (e) {}
});
