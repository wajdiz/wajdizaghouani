/// <reference path="../pb_data/types.d.ts" />
// Memory Lane (/sites/memories). All logic is in memories_lib.js.
// Checks every new or edited memory, keeps each account and the whole server inside a storage limit,
// and runs the year rooms that an owner opens to friends with an invite link.
onRecordCreateRequest((e) => { require(`${__hooks}/memories_lib.js`).beforeCreate(e); return e.next(); }, "memories_items");
onRecordUpdateRequest((e) => { require(`${__hooks}/memories_lib.js`).beforeUpdate(e); return e.next(); }, "memories_items");
routerAdd("GET", "/api/memories/usage", (e) => require(`${__hooks}/memories_lib.js`).usage(e), $apis.requireAuth());
routerAdd("GET", "/api/memories/rooms", (e) => require(`${__hooks}/memories_lib.js`).rooms(e), $apis.requireAuth());
routerAdd("POST", "/api/memories/rooms/share", (e) => require(`${__hooks}/memories_lib.js`).share(e), $apis.requireAuth());
routerAdd("POST", "/api/memories/rooms/unshare", (e) => require(`${__hooks}/memories_lib.js`).unshare(e), $apis.requireAuth());
routerAdd("POST", "/api/memories/rooms/remove", (e) => require(`${__hooks}/memories_lib.js`).removeMember(e), $apis.requireAuth());
routerAdd("POST", "/api/memories/rooms/leave", (e) => require(`${__hooks}/memories_lib.js`).leave(e), $apis.requireAuth());
routerAdd("POST", "/api/memories/rooms/join", (e) => require(`${__hooks}/memories_lib.js`).join(e), $apis.requireAuth());
// family tree: relatives may only link to relatives of the same owner
onRecordCreateRequest((e) => { require(`${__hooks}/memories_lib.js`).checkKin(e, true); return e.next(); }, "memories_kin");
onRecordUpdateRequest((e) => { require(`${__hooks}/memories_lib.js`).checkKin(e, false); return e.next(); }, "memories_kin");
