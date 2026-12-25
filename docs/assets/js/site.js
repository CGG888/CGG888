/* mtoo.vip — Liquid Glass behaviour. No dependencies, no tracking.

   Three jobs:
   1. real edge refraction for the glass layer (Chromium), with the CSS blur
      recipe kept as the fallback for every other engine;
   2. the floating nav switches from clear glass (over the dark hero scene) to
      tinted glass (over paper);
   3. footer year.

   Glass is only ever applied to controls — the nav capsule and the capsule
   buttons on the scene. Cards and body copy stay on solid surfaces. */
(function () {
  "use strict";

  /* ---------- footer year ---------- */
  var y = String(new Date().getFullYear());
  document.querySelectorAll("[data-year]").forEach(function (n) {
    n.textContent = y;
  });

  /* ---------- nav: clear glass over the scene, tinted over paper ---------- */
  var nav = document.querySelector(".nav");
  var scene = document.querySelector(".scene");
  if (nav) {
    if (!scene || !("IntersectionObserver" in window)) {
      nav.classList.add("is-paper");
    } else {
      var io = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (e) {
            nav.classList.toggle("is-paper", !e.isIntersecting);
          });
        },
        /* the bar is 56px tall and floats 16px from the top: flip once the
           scene has scrolled out from under it */
        { rootMargin: "-88px 0px 0px 0px", threshold: 0 }
      );
      io.observe(scene);
    }
  }

  /* ---------- refraction ---------- */

  var SVG_NS = "http://www.w3.org/2000/svg";
  var host = document.createElementNS(SVG_NS, "svg");
  host.setAttribute("width", "0");
  host.setAttribute("height", "0");
  host.setAttribute("aria-hidden", "true");
  host.style.position = "absolute";
  document.body.appendChild(host);

  function canRefract() {
    return !!(window.CSS && CSS.supports && CSS.supports("backdrop-filter", "url(#lg-probe)"));
  }

  function clamp(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v;
  }

  /* Displacement map for a rounded rectangle: flat in the centre, bending only
     in a narrow band along the rim, strongest at the very edge. R/G carry the
     x/y offset, 128 = no displacement. */
  function buildMap(w, h, r, band, amp) {
    var c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    var ctx = c.getContext("2d");
    var img = ctx.createImageData(w, h);
    var d = img.data;
    var hw = w / 2;
    var hh = h / 2;
    r = Math.max(0, Math.min(r, hw, hh));

    for (var py0 = 0; py0 < h; py0++) {
      for (var px0 = 0; px0 < w; px0++) {
        var px = px0 + 0.5 - hw;
        var py = py0 + 0.5 - hh;
        var qx = Math.abs(px) - (hw - r);
        var qy = Math.abs(py) - (hh - r);
        var ox = qx > 0 ? qx : 0;
        var oy = qy > 0 ? qy : 0;
        /* signed distance to the rounded-rect edge, negative inside */
        var sd = Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - r;
        var dist = -sd;
        var i = (py0 * w + px0) * 4;

        if (dist >= band || dist < 0) {
          d[i] = 128;
          d[i + 1] = 128;
          d[i + 2] = 128;
          d[i + 3] = 255;
          continue;
        }

        var t = 1 - dist / band; /* 0 at the inner edge of the band → 1 at the rim */
        var k = t * t * (3 - 2 * t);

        var nx;
        var ny;
        if (qx > 0 && qy > 0) {
          var l = Math.sqrt(qx * qx + qy * qy) || 1;
          nx = (qx / l) * (px < 0 ? -1 : 1);
          ny = (qy / l) * (py < 0 ? -1 : 1);
        } else if (qx > qy) {
          nx = px < 0 ? -1 : 1;
          ny = 0;
        } else {
          nx = 0;
          ny = py < 0 ? -1 : 1;
        }

        /* the backdrop is pulled toward the centre, so the offset opposes the
           outward normal */
        d[i] = clamp(128 - nx * k * amp * 127);
        d[i + 1] = clamp(128 - ny * k * amp * 127);
        d[i + 2] = 128;
        d[i + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
    return c.toDataURL("image/png");
  }

  function makeFilter(id, map, w, h, scale) {
    var f = document.createElementNS(SVG_NS, "filter");
    f.setAttribute("id", id);
    f.setAttribute("filterUnits", "userSpaceOnUse");
    f.setAttribute("primitiveUnits", "userSpaceOnUse");
    f.setAttribute("color-interpolation-filters", "sRGB");
    f.setAttribute("x", "0");
    f.setAttribute("y", "0");
    f.setAttribute("width", w);
    f.setAttribute("height", h);

    var feImage = document.createElementNS(SVG_NS, "feImage");
    feImage.setAttribute("href", map);
    feImage.setAttribute("x", "0");
    feImage.setAttribute("y", "0");
    feImage.setAttribute("width", w);
    feImage.setAttribute("height", h);
    feImage.setAttribute("preserveAspectRatio", "none");
    feImage.setAttribute("result", "map");
    f.appendChild(feImage);

    var feDisp = document.createElementNS(SVG_NS, "feDisplacementMap");
    feDisp.setAttribute("in", "SourceGraphic");
    feDisp.setAttribute("in2", "map");
    feDisp.setAttribute("scale", scale);
    feDisp.setAttribute("xChannelSelector", "R");
    feDisp.setAttribute("yChannelSelector", "G");
    f.appendChild(feDisp);

    host.appendChild(f);
    return f;
  }

  var refract = canRefract();
  var counter = 0;

  function applyGlass(el) {
    var box = el.getBoundingClientRect();
    var w = Math.round(box.width);
    var h = Math.round(box.height);
    if (w < 8 || h < 8) return;

    var radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    if (radius > Math.min(w, h) / 2) radius = Math.min(w, h) / 2;
    var band = Math.max(8, Math.min(20, Math.min(w, h) / 2 - 4));

    var id = "lg-" + ++counter;
    makeFilter(id, buildMap(w, h, radius, band, 0.72), w, h, 14);

    /* a little blur keeps the centre calm; the displacement does the bending */
    el.style.backdropFilter = "url(#" + id + ") blur(2px) saturate(1.15)";
    el.style.webkitBackdropFilter = "url(#" + id + ") blur(2px) saturate(1.15)";
    el.setAttribute("data-glass-ready", "1");
  }

  var glassNodes = [].slice.call(document.querySelectorAll("[data-glass]"));

  if (refract && glassNodes.length) {
    glassNodes.forEach(applyGlass);

    var timer = null;
    window.addEventListener("resize", function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        while (host.firstChild) host.removeChild(host.firstChild);
        glassNodes.forEach(applyGlass);
      }, 220);
    });
  }

  /* ---------- pointer-following glint ---------- */
  glassNodes.forEach(function (el) {
    el.addEventListener("pointermove", function (e) {
      var box = el.getBoundingClientRect();
      el.style.setProperty("--mx", e.clientX - box.left + "px");
      el.style.setProperty("--my", e.clientY - box.top + "px");
    });
  });
})();
