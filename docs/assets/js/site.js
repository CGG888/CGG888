/* mtoo.vip — page behaviour. no dependencies, no tracking. */
(function () {
  "use strict";

  /* footer year */
  var y = String(new Date().getFullYear());
  document.querySelectorAll("[data-year]").forEach(function (n) {
    n.textContent = y;
  });
})();
