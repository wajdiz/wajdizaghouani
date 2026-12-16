/// <reference path="../pb_data/types.d.ts" />
// Home Tasks: the housekeeper can sign in with a PIN only (no email). Only a keyed hash of the PIN is kept.
migrate((app) => {
  const c = app.findCollectionByNameOrId("hh_members");
  if (!c.fields.getByName("pin_hash")) c.fields.add(new TextField({ name: "pin_hash", hidden: true, max: 200 }));
  c.addIndex("idx_hh_members_pin", true, "pin_hash", "pin_hash != ''");
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("hh_members");
  c.removeIndex("idx_hh_members_pin");
  if (c.fields.getByName("pin_hash")) c.fields.removeByName("pin_hash");
  app.save(c);
});
