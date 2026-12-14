/// <reference path="../pb_data/types.d.ts" />
// Home Tasks: Tagalog text for each task template ({title, steps, safety}).
migrate((app) => {
  const c = app.findCollectionByNameOrId("hh_templates");
  if (!c.fields.getByName("tl")) { c.fields.add(new JSONField({ name: "tl", maxSize: 200000 })); app.save(c); }
}, (app) => {
  const c = app.findCollectionByNameOrId("hh_templates");
  if (c.fields.getByName("tl")) { c.fields.removeByName("tl"); app.save(c); }
});
