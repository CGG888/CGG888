/* Renders the two entrance projects from the build-time snapshot.

   The pages are static: this only reads assets/data/projects.json and draws the
   cards. Numbers on screen (stars / forks / release / last push) are re-read from
   GitHub every time the page opens; the snapshot is the offline fallback. */
(function () {
  "use strict";

  var host = document.getElementById("pinned");
  if (!host) return;

  var stamp = document.getElementById("data-stamp");
  var full = host.getAttribute("data-detail") === "full";

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }

  function nums(n) {
    return String(n == null ? 0 : n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function shot(src, alt) {
    var img = el("img");
    img.src = src;
    img.alt = alt;
    img.loading = "lazy";
    img.decoding = "async";
    return img;
  }

  function stat(parent, label, key, value, p) {
    var s = el("span");
    var b = el("b", "", value);
    b.setAttribute("data-live", key);
    b.setAttribute("data-repo", p.name);
    s.appendChild(b);
    s.appendChild(document.createTextNode(" " + label));
    parent.appendChild(s);
  }

  function card(p) {
    var art = el("article", "card");

    var box = el("div", "card-shot");
    if (p.cover) {
      box.appendChild(shot(p.cover, p.name + " 界面截图"));
    } else {
      box.classList.add("is-empty");
      box.appendChild(el("span", "", "NO SCREENSHOT"));
    }
    art.appendChild(box);

    var body = el("div", "card-body");
    body.appendChild(el("p", "card-role", [p.role, p.lang].filter(Boolean).join(" · ")));

    var title = el("h3", "card-title", p.display || p.name);
    if (p.cn) title.appendChild(el("span", "cn", p.cn));
    body.appendChild(title);

    if (p.tagline) body.appendChild(el("p", "card-tagline", p.tagline));

    if (full) {
      if (p.description) body.appendChild(el("p", "card-desc", p.description));
      if (p.note) body.appendChild(el("p", "card-note", p.note));
    }

    if (p.chips && p.chips.length) {
      var chips = el("div", "chips");
      p.chips.forEach(function (c) {
        chips.appendChild(el("span", "chip", c));
      });
      body.appendChild(chips);
    }

    if (full && p.points && p.points.length) {
      var ul = el("ul", "points");
      p.points.forEach(function (pt) {
        ul.appendChild(el("li", "", pt));
      });
      body.appendChild(ul);
    }

    if (full && p.gallery && p.gallery.length) {
      var gal = el("div", "gallery");
      p.gallery.forEach(function (src, i) {
        var a = el("a");
        a.href = src;
        a.target = "_blank";
        a.rel = "noopener";
        a.appendChild(shot(src, p.name + " 截图 " + (i + 2)));
        gal.appendChild(a);
      });
      body.appendChild(gal);
    }

    var meta = el("div", "meta");
    stat(meta, "star", "stars", nums(p.stars) + "★", p);
    stat(meta, "fork", "forks", nums(p.forks), p);
    stat(meta, "release", "release", p.release || "—", p);
    if (p.pushedAt) stat(meta, "最后提交", "pushed", p.pushedAt, p);
    body.appendChild(meta);

    var cta = el("div", "card-cta");
    var a1 = el("a", "btn btn-sm", "源码 ↗");
    a1.href = p.url;
    a1.target = "_blank";
    a1.rel = "noopener";
    cta.appendChild(a1);
    if (p.homepage) {
      var a2 = el("a", "btn btn-sm", "官网 ↗");
      a2.href = p.homepage;
      a2.target = "_blank";
      a2.rel = "noopener";
      cta.appendChild(a2);
    }
    body.appendChild(cta);

    art.appendChild(body);
    return art;
  }

  /* ---------- live numbers ---------- */

  var LIVE = {
    gh: "https://api.github.com/repos/CGG888/",
    ungh: "https://ungh.cc/repos/CGG888/",
  };

  function jget(url) {
    return fetch(url, { cache: "no-store", headers: { accept: "application/json" } }).then(function (r) {
      if (!r.ok) throw new Error(r.status + " " + url);
      return r.json();
    });
  }

  function fromGitHub(name) {
    return jget(LIVE.gh + name).then(function (d) {
      var out = {
        stars: d.stargazers_count,
        forks: d.forks_count,
        release: null,
        pushedAt: (d.pushed_at || "").slice(0, 10),
      };
      return jget(LIVE.gh + name + "/releases/latest").then(
        function (rel) {
          out.release = rel && rel.tag_name ? rel.tag_name : "";
          return out;
        },
        function () {
          return out; /* unknown release — never blank the snapshot */
        }
      );
    });
  }

  function fromUngh(name) {
    return jget(LIVE.ungh + name).then(function (root) {
      var repo = (root && root.repo) || {};
      return {
        stars: repo.stars,
        forks: repo.forks,
        release: null,
        pushedAt: (repo.pushedAt || "").slice(0, 10),
      };
    });
  }

  /* api.github.com first: its limits are published (60/hour anonymous, 2 calls per
     repo here). ungh.cc has no documented limit but answers 403 on bursts, so it is
     only the fallback. */
  function liveFor(name) {
    return fromGitHub(name).catch(function () {
      return fromUngh(name);
    });
  }

  var CACHE_KEY = "mtoo.live.v1";
  var CACHE_TTL = 5 * 60 * 1000;

  function readCache() {
    try {
      var o = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
      if (!o || !o.at || !o.map) return null;
      if (Date.now() - o.at > CACHE_TTL) return null;
      return { map: o.map, age: Math.round((Date.now() - o.at) / 1000) };
    } catch (e) {
      return null;
    }
  }

  function writeCache(map) {
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), map: map }));
    } catch (e) {
      /* private mode / quota — not worth reporting */
    }
  }

  function num2(n) {
    return typeof n === "number" ? nums(n) : null;
  }

  function paint(map) {
    document.querySelectorAll("[data-live][data-repo]").forEach(function (n) {
      var v = map[n.getAttribute("data-repo")];
      if (!v) return;
      var key = n.getAttribute("data-live");
      var val = null;
      if (key === "stars") val = num2(v.stars);
      else if (key === "forks") val = num2(v.forks);
      else if (key === "release") {
        if (v.release == null) return;
        val = v.release || "—";
      } else if (key === "pushed") {
        if (!v.pushedAt) return;
        val = v.pushedAt;
      }
      if (val == null) return;
      if (key === "stars") val += "★";
      if (String(n.textContent) === String(val)) return;
      n.textContent = val;
      n.classList.add("is-fresh");
      setTimeout(function () {
        n.classList.remove("is-fresh");
      }, 1800);
    });
  }

  function clock() {
    var d = new Date();
    function p(x) {
      return (x < 10 ? "0" : "") + x;
    }
    return p(d.getHours()) + ":" + p(d.getMinutes());
  }

  function syncLive(list) {
    var names = [];
    list.forEach(function (p) {
      if (p && p.name && names.indexOf(p.name) === -1) names.push(p.name);
    });
    if (!names.length || !window.fetch) return;

    var cached = readCache();
    if (cached) {
      paint(cached.map);
      if (stamp) {
        stamp.textContent = "LIVE · " + names.length + " 个仓库已核对（" + cached.age + " 秒前读取）";
        stamp.classList.add("is-live");
      }
      return;
    }

    var map = {};
    var ok = 0;
    var i = 0;

    function finish() {
      if (!ok) {
        if (stamp) {
          stamp.textContent = "实时源暂时不可用 · 以上数字取自构建快照，刷新可重试";
          stamp.classList.remove("is-live");
        }
        return;
      }
      paint(map);
      writeCache(map);
      if (stamp) {
        stamp.textContent = "LIVE " + clock() + " · " + ok + "/" + names.length + " 个仓库已实时核对 · 星标、fork 与版本直连 GitHub";
        stamp.classList.add("is-live");
      }
    }

    function step() {
      if (i >= names.length) {
        finish();
        return;
      }
      var name = names[i++];
      liveFor(name)
        .then(
          function (v) {
            map[name] = v;
            ok++;
          },
          function () {}
        )
        .then(function () {
          return new Promise(function (res) {
            setTimeout(res, 200);
          });
        })
        .then(step);
    }

    step();
  }

  /* [data-count] mirrors the snapshot's totals into the prose. */
  function paintCount(total, pinned) {
    var vals = {
      repos: total,
      pinned: pinned,
      "pinned-pad": (pinned < 10 ? "0" : "") + pinned,
      rest: total - pinned,
    };
    document.querySelectorAll("[data-count]").forEach(function (n) {
      var v = vals[n.getAttribute("data-count")];
      if (v != null) n.textContent = String(v);
    });
  }

  fetch("assets/data/projects.json", { cache: "no-cache" })
    .then(function (r) {
      if (!r.ok) throw new Error("projects.json " + r.status);
      return r.json();
    })
    .then(function (data) {
      var list = data.pinned || [];
      list.forEach(function (p) {
        host.appendChild(card(p));
      });

      if (stamp) {
        stamp.textContent = "SNAPSHOT " + (data.generatedAt || "").slice(0, 10) + " · 正在向仓库核对…";
      }
      if (data.account && data.account.publicRepos) {
        paintCount(data.account.publicRepos, list.length);
      }
      syncLive(list);
    })
    .catch(function (err) {
      host.appendChild(el("p", "sec-note", "载入 assets/data/projects.json 失败：" + err.message));
    });
})();
