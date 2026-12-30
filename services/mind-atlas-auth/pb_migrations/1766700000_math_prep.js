/// <reference path="../pb_data/types.d.ts" />
// Math Prep (/sites/math-prep). A parent (an Atlas account) adds a student; the student signs in with
// a PIN and works through maths preps; the parent sees what was done.
// Private: every rule is null, so both collections are reachable only through /api/mp/* (pb_hooks/mathprep.pb.js).
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const stamps = [
    { name: "created", type: "autodate", onCreate: true, onUpdate: false },
    { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
  ];
  const closed = { listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null };
  const students = new Collection(Object.assign({
    type: "base", name: "mp_students",
    fields: [
      // the student's own sign-in (a users record with a made-up address; see mathprep_lib.js)
      { name: "user", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      // the Atlas accounts that may see this student's progress
      { name: "parents", type: "relation", collectionId: users.id, maxSelect: 6, cascadeDelete: false },
      { name: "name", type: "text", required: true, max: 80 },
      { name: "grade", type: "text", max: 40 },
      { name: "pin_hash", type: "text", hidden: true, max: 200 },
      { name: "active", type: "bool" },
    ].concat(stamps),
    indexes: [
      "CREATE UNIQUE INDEX idx_mp_students_user ON mp_students (user)",
      "CREATE UNIQUE INDEX idx_mp_students_pin ON mp_students (pin_hash) WHERE pin_hash != ''",
    ],
  }, closed));
  app.save(students);
  const progress = new Collection(Object.assign({
    type: "base", name: "mp_progress",
    fields: [
      { name: "student", type: "relation", required: true, collectionId: students.id, maxSelect: 1, cascadeDelete: true },
      { name: "quiz", type: "text", required: true, max: 60 },
      { name: "data", type: "json", maxSize: 1000000 },   // what was answered, tried and opened, per question
      { name: "secs", type: "number" },                   // active time on this prep, in seconds
      { name: "last", type: "date" },                     // last activity
    ].concat(stamps),
    indexes: ["CREATE UNIQUE INDEX idx_mp_progress_sq ON mp_progress (student, quiz)"],
  }, closed));
  app.save(progress);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("mp_progress"));
  app.delete(app.findCollectionByNameOrId("mp_students"));
});
