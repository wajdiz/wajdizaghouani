/* Dorm Kitchen Atlas -> Home Tasks: adds an "Add to home menu" button on recipe pages,
   only for signed-in family members of the household. Everyone else sees nothing. */
(function () {
  "use strict";
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var API = (LOCAL && sessionStorage.getItem("hh-api")) || "https://atlas-api.wajdizaghouani.com";
  var auth = null;
  try { auth = JSON.parse(localStorage.getItem("mind-atlas-auth") || "null"); } catch (e) {}
  if (!auth || !auth.token) return;
  fetch(API + "/api/hh/me", { headers: { Authorization: auth.token }, cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (me) {
      if (!me || !me.member || (me.role !== "owner" && me.role !== "supervisor")) return;
      var detail = document.getElementById("detail");
      if (!detail) return;
      function add() {
        if (detail.querySelector(".hh-add")) return;
        var cat = detail.querySelector(".category"), body = detail.querySelector(".modalbody");
        var m = cat && /Recipe\s+0*(\d+)/.exec(cat.textContent);
        if (!m || !body) return;
        var a = document.createElement("a");
        a.className = "hh-add";
        a.href = "/sites/household/#cook?add=" + m[1];
        a.textContent = "🏠 Add to home menu (Home Tasks)";
        a.style.cssText = "display:block;text-align:center;margin:0 0 14px;padding:12px;border-radius:12px;background:#24663a;color:#fff;font-weight:800;text-decoration:none";
        body.insertBefore(a, body.firstChild);
      }
      new MutationObserver(add).observe(detail, { childList: true });
      add();
    })
    .catch(function () {});
})();
