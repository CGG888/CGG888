#!/usr/bin/env node
/**
 * build-profile.cjs — draw the self-hosted art for github.com/CGG888.
 *
 * Everything on the profile is generated from real data and real screenshots:
 *   tools/profile-snapshot.json       GitHub GraphQL telemetry (this script refreshes it)
 *   docs/assets/data/projects.json    pinned project facts (tools/build-projects.cjs)
 *   docs/assets/img/projects/*.webp   actual app screenshots, embedded into the project cards
 *
 * USAGE
 *   node tools/build-profile.cjs                 # refresh data + draw every asset
 *   node tools/build-profile.cjs --offline       # redraw from the last snapshot
 *   node tools/build-profile.cjs --telemetry-only --out=path/telemetry.svg
 *                                                # what the daily GitHub Action runs
 *   node tools/build-profile.cjs --cards-only --out=path/to/dir
 *                                                # redraw the featured project cards
 *                                                # (stars / forks / release are live)
 *
 * TOKEN: $GH_TOKEN / $GITHUB_TOKEN, else the github.com entry in ~/.git-credentials.
 * Nothing here is a third-party badge service: the SVGs live in this repository.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "docs", "assets", "profile");
const SNAPSHOT = path.join(ROOT, "tools", "profile-snapshot.json");
const PROJECTS = path.join(ROOT, "docs", "assets", "data", "projects.json");
const ARGS = process.argv.slice(2);
const TELEMETRY_ONLY = ARGS.includes("--telemetry-only");
const CARDS_ONLY = ARGS.includes("--cards-only");
const OFFLINE = ARGS.includes("--offline");
const STRICT = TELEMETRY_ONLY || CARDS_ONLY || ARGS.includes("--strict");
function argValue(name, fallback) {
  const hit = ARGS.find((a) => a === name || a.startsWith(name + "="));
  if (!hit) return fallback;
  if (hit.includes("=")) return hit.slice(hit.indexOf("=") + 1);
  const i = ARGS.indexOf(hit);
  return ARGS[i + 1] || fallback;
}
const TELEMETRY_OUT = path.resolve(argValue("--out", path.join(OUT, "telemetry.svg")));
const OUT_EXPLICIT = ARGS.some((a) => a === "--out" || a.startsWith("--out="));

const C = {
  bg: "#080C14",
  bg2: "#0A111C",
  panel: "#0B1420",
  border: "#1B2C3D",
  border2: "#22384C",
  ink: "#F1FAFF",
  text: "#DCEBFA",
  muted: "#8FA8BF",
  dim: "#6F879D",
  cyan: "#5CEBFF",
  cyanDeep: "#00A6B8",
  magenta: "#FF6BD6",
  green: "#5CF2B5",
  amber: "#FFD166",
};

const SANS = "'Bahnschrift','Segoe UI Variable Display','Segoe UI','Helvetica Neue','Microsoft YaHei','PingFang SC','Noto Sans SC',sans-serif";
const CJK = "'Microsoft YaHei','PingFang SC','Hiragino Sans GB','Noto Sans SC','Source Han Sans SC',sans-serif";
const MONO = "'Cascadia Mono','JetBrains Mono','SFMono-Regular','Menlo',Consolas,'Liberation Mono',monospace";

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const n1 = (n) => Math.round(n * 100) / 100;

function svg(w, h, title, desc, body, css) {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="title desc">`,
    `<title id="title">${esc(title)}</title>`,
    `<desc id="desc">${esc(desc)}</desc>`,
    css ? `<style>${css}</style>` : "",
    body,
    "</svg>",
    "",
  ].filter(Boolean).join("\n");
}

function write(rel, content) {
  const dst = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, content);
  return dst;
}

/* ------------------------------------------------------------------ data --- */

function tokens() {
  const out = [];
  if (process.env.GH_TOKEN) out.push(process.env.GH_TOKEN);
  if (process.env.GITHUB_TOKEN) out.push(process.env.GITHUB_TOKEN);
  try {
    const store = path.join(os.homedir(), ".git-credentials");
    for (const line of fs.readFileSync(store, "utf8").split(/\r?\n/)) {
      const m = line.match(/^https:\/\/(?:([^:@/]*)(?::([^@/]*))?@)?github\.com\/?$/);
      const s = m && (m[2] || m[1] || "");
      if (s && s.startsWith("gh")) out.push(s);
    }
  } catch { /* no credential store — env token may still exist */ }
  return [...new Set(out)].sort((a, b) => a.length - b.length);
}

const QUERY = `query($login:String!,$after:String){
  user(login:$login){
    login name bio createdAt
    followers{totalCount} following{totalCount}
    repositories(ownerAffiliations:OWNER,privacy:PUBLIC){totalCount}
    contributionsCollection{
      contributionYears totalCommitContributions totalIssueContributions
      totalPullRequestContributions totalPullRequestReviewContributions
      contributionCalendar{totalContributions weeks{contributionDays{date contributionCount weekday}}}
    }
    repos: repositories(first:100,after:$after,ownerAffiliations:OWNER,privacy:PUBLIC,isFork:false,orderBy:{field:STARGAZERS,direction:DESC}){
      totalCount
      pageInfo{hasNextPage endCursor}
      nodes{name stargazerCount forkCount primaryLanguage{name}}
    }
  }
}`;

async function fetchSnapshot() {
  const list = tokens();
  if (!list.length) throw new Error("no GitHub token (GH_TOKEN / GITHUB_TOKEN / ~/.git-credentials)");
  let last = null;
  for (const token of list) {
    try {
      const all = [];
      let after = null;
      let u = null;
      for (let page = 0; page < 10; page++) {
        const r = await fetch("https://api.github.com/graphql", {
          method: "POST",
          headers: {
            authorization: "bearer " + token,
            "content-type": "application/json",
            "user-agent": "mtoo-profile",
          },
          body: JSON.stringify({ query: QUERY, variables: { login: "CGG888", after } }),
          signal: AbortSignal.timeout(25000),
        });
        const j = await r.json();
        if (!r.ok || j.errors || !j.data || !j.data.user) {
          throw new Error(`HTTP ${r.status} ${(j.errors || []).map((e) => e.message).join(" | ") || j.message || ""}`);
        }
        u = j.data.user;
        all.push(...u.repos.nodes);
        after = u.repos.pageInfo.hasNextPage ? u.repos.pageInfo.endCursor : null;
        if (!after) break;
      }
      const days = u.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays);
      const nonzero = days.map((d) => d.contributionCount).filter((n) => n > 0).sort((a, b) => a - b);
      let current = 0;
      let longest = 0;
      let run = 0;
      for (const d of days) {
        if (d.contributionCount > 0) { run++; longest = Math.max(longest, run); } else run = 0;
      }
      let i = days.length - 1;
      if (i >= 0 && days[i].contributionCount === 0) i--; // today is not over yet
      while (i >= 0 && days[i].contributionCount > 0) { current++; i--; }
      const q = (p) => nonzero[Math.min(nonzero.length - 1, Math.floor(nonzero.length * p))] || 0;
      return {
        fetchedAt: new Date().toISOString(),
        user: {
          login: u.login,
          name: u.name,
          bio: u.bio,
          createdAt: u.createdAt,
          followers: u.followers.totalCount,
          following: u.following.totalCount,
          publicRepos: u.repositories.totalCount,
          originalRepos: u.repos.totalCount,
          totalStars: all.reduce((a, r) => a + r.stargazerCount, 0),
          totalForks: all.reduce((a, r) => a + r.forkCount, 0),
        },
        contributions: {
          total: u.contributionsCollection.contributionCalendar.totalContributions,
          commits: u.contributionsCollection.totalCommitContributions,
          issues: u.contributionsCollection.totalIssueContributions,
          prs: u.contributionsCollection.totalPullRequestContributions,
          reviews: u.contributionsCollection.totalPullRequestReviewContributions,
          currentStreak: current,
          longestStreak: longest,
          activeDays: nonzero.length,
          maxDay: nonzero[nonzero.length - 1] || 0,
          p50: q(0.5),
          p75: q(0.75),
          p90: q(0.9),
          p95: q(0.95),
          weeks: u.contributionsCollection.contributionCalendar.weeks.length,
          first: days.length ? days[0].date : "",
          last: days.length ? days[days.length - 1].date : "",
        },
        calendar: u.contributionsCollection.contributionCalendar,
        topRepos: all.slice(0, 8),
      };
    } catch (e) {
      last = e;
      console.warn("  graphql attempt failed: " + e.message);
    }
  }
  throw last || new Error("GraphQL failed");
}

async function fetchLatestRelease(repo) {
  const list = tokens();
  if (!list.length) throw new Error("no GitHub token");
  const r = await fetch(`https://api.github.com/repos/CGG888/${repo}/releases/latest`, {
    headers: {
      authorization: "bearer " + list[0],
      accept: "application/vnd.github+json",
      "user-agent": "mtoo-profile",
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const j = await r.json();
  return j.tag_name || "";
}

async function loadSnapshot() {
  if (!OFFLINE) {
    try {
      const s = await fetchSnapshot();
      if (!TELEMETRY_ONLY) {
        fs.writeFileSync(SNAPSHOT, JSON.stringify(s, null, 2) + "\n");
        console.log("  refreshed tools/profile-snapshot.json — " + fmt(s.contributions.total) + " contributions, " + fmt(s.user.totalStars) + " stars");
      }
      return s;
    } catch (e) {
      if (STRICT) throw e;
      console.warn("  live data unavailable (" + e.message + ") — using the last snapshot");
    }
  }
  if (!fs.existsSync(SNAPSHOT)) throw new Error("no snapshot at " + SNAPSHOT);
  return JSON.parse(fs.readFileSync(SNAPSHOT, "utf8"));
}

/* ------------------------------------------------------------- typography --- */

function charW(ch, size, mono) {
  const cp = ch.codePointAt(0);
  if (cp >= 0x2e80 || "，。：；！？「」『』（）—…·".includes(ch)) return size;
  if (mono) return size * 0.6;
  if (ch === " ") return size * 0.3;
  if (/[A-Z]/.test(ch)) return size * 0.64;
  if (/[0-9]/.test(ch)) return size * 0.58;
  if (/[ilI.,:;'|!]/.test(ch)) return size * 0.3;
  if (/[mwMW@]/.test(ch)) return size * 0.85;
  return size * 0.56;
}
function textW(str, size, mono) {
  let w = 0;
  for (const ch of String(str)) w += charW(ch, size, mono);
  return w;
}

/* greedy wrap that works for mixed CJK / latin: latin words stay whole, CJK
   breaks per character. Returns the lines, never a single overflowing one. */
function wrapText(str, size, maxW, mono) {
  const units = [];
  let buf = "";
  for (const ch of String(str || "")) {
    if (/[A-Za-z0-9_.#+/-]/.test(ch)) {
      buf += ch;
    } else {
      if (buf) { units.push(buf); buf = ""; }
      units.push(ch);
    }
  }
  if (buf) units.push(buf);

  const lines = [];
  let cur = "";
  let w = 0;
  for (const u of units) {
    const uw = textW(u, size, mono);
    if (cur && w + uw > maxW) {
      lines.push(cur.replace(/\s+$/, ""));
      cur = u === " " ? "" : u;
      w = u === " " ? 0 : uw;
    } else {
      cur += u;
      w += uw;
    }
  }
  if (cur.trim()) lines.push(cur.replace(/\s+$/, ""));
  return lines;
}

/* ---------------------------------------------------------------- buttons --- */

function makeButton(b) {
  const h = 46;
  const w = b.w;
  const accent = b.accent || C.cyan;
  const primary = !!b.primary;
  const fill = primary ? "url(#btnGrad)" : "#0B1522";
  const stroke = primary ? "none" : accent;
  const ink = primary ? "#04131A" : C.text;
  const fs = primary ? 16 : 15;
  const tx = primary ? 24 : 35;
  const arrow = primary
    ? `<path d="M${w - 31} 27 L${w - 20} 16 M${w - 28} 16 H${w - 20} V24" fill="none" stroke="#04131A" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
    : "";
  const dot = primary ? "" : `<circle cx="22" cy="${h / 2}" r="3" fill="${accent}"/>`;
  const defs = primary
    ? `<defs><linearGradient id="btnGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7BF7FF"/><stop offset=".55" stop-color="#4DE8F7"/><stop offset="1" stop-color="#7AF5CF"/></linearGradient></defs>`
    : "";
  const body = [
    defs,
    `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${(h - 2) / 2}" fill="${fill}" stroke="${stroke}" stroke-opacity="${primary ? 0 : 0.34}" stroke-width="1.2"/>`,
    dot,
    `<text x="${tx}" y="29.5" font-family="${SANS}" font-size="${fs}" font-weight="600" letter-spacing=".2" fill="${ink}">${esc(b.label)}</text>`,
    arrow,
  ].join("\n");
  return svg(w, h, b.label, b.label + " — CGG888", body);
}

const BUTTONS = [
  { file: "link-site.svg", label: "mtoo.vip", w: 150, primary: true },
  { file: "link-projects.svg", label: "项目 Projects", w: 160 },
  { file: "link-about.svg", label: "关于 About", w: 140 },
  { file: "link-sponsor.svg", label: "赞助 Sponsor", w: 158, accent: C.magenta },
  { file: "link-email.svg", label: "写信 Email", w: 140 },
];

/* ------------------------------------------------------------ tech badges --- */

const TECH = [
  ["rust.svg", "Rust", "#FF9F5A"],
  ["csharp.svg", "C#", "#9B7BFF"],
  ["dotnet.svg", ".NET", "#6C8CFF"],
  ["wpf.svg", "WPF", "#4CB8FF"],
  ["libmpv.svg", "libmpv", "#5CEBFF"],
  ["javascript.svg", "JavaScript", "#FFE066"],
  ["nodejs.svg", "Node.js", "#5CF2A6"],
  ["docker.svg", "Docker", "#4DA6FF"],
  ["linux.svg", "Linux", "#FFD166"],
  ["nginx.svg", "Nginx", "#42D392"],
  ["webdav.svg", "WebDAV", "#FF6BD6"],
];

function makeTech(label, color) {
  const h = 40;
  const fs = 15;
  const w = Math.ceil(30 + textW(label, fs, false) + 17);
  const body = [
    `<rect x=".75" y=".75" width="${w - 1.5}" height="${h - 1.5}" rx="${(h - 1.5) / 2}" fill="#0B1420" stroke="#22384C" stroke-width="1.5"/>`,
    `<circle cx="18" cy="20" r="3.4" fill="${color}"/>`,
    `<circle cx="18" cy="20" r="7" fill="${color}" opacity=".11"/>`,
    `<text x="30" y="25.3" font-family="${SANS}" font-size="${fs}" font-weight="600" fill="${C.text}">${esc(label)}</text>`,
  ].join("\n");
  return { svg: svg(w, h, label, label + " — tool in the CGG888 stack", body), w };
}

/* ------------------------------------------------------------------- hero --- */

function makeHero() {
  const W = 1200, H = 480, cx = 954, cy = 238;
  let ticks = "";
  for (let i = 0; i < 48; i++) {
    const a = (i * 7.5 * Math.PI) / 180;
    const major = i % 4 === 0;
    const r1 = 177;
    const r2 = major ? 188 : 182;
    ticks += `<line x1="${n1(cx + r1 * Math.cos(a))}" y1="${n1(cy + r1 * Math.sin(a))}" x2="${n1(cx + r2 * Math.cos(a))}" y2="${n1(cy + r2 * Math.sin(a))}" stroke="#5CEBFF" stroke-opacity="${major ? 0.55 : 0.22}" stroke-width="${major ? 1.6 : 1}"/>`;
  }
  const r = 168;
  const a0 = (-18 * Math.PI) / 180;
  const a1 = (34 * Math.PI) / 180;
  const p0 = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)];
  const p1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
  const wedge = `M${cx} ${cy} L${n1(p0[0])} ${n1(p0[1])} A${r} ${r} 0 0 1 ${n1(p1[0])} ${n1(p1[1])} Z`;
  const leadX = cx + r * Math.cos(a1), leadY = cy + r * Math.sin(a1);

  const css = `
    .sweep{animation:spin 9s linear infinite;transform-origin:${cx}px ${cy}px;transform-box:view-box}
    .orbit-a{animation:spin 17s linear infinite;transform-origin:${cx}px ${cy}px;transform-box:view-box}
    .orbit-b{animation:spin 26s linear infinite reverse;transform-origin:${cx}px ${cy}px;transform-box:view-box}
    .pulse{animation:pulse 3.4s ease-out infinite;transform-origin:${cx}px ${cy}px;transform-box:view-box}
    .pulse2{animation-delay:1.7s}
    .live{animation:breathe 3.2s ease-in-out infinite}
    @keyframes spin{to{transform:rotate(360deg)}}
    @keyframes pulse{0%{transform:scale(.55);opacity:.7}100%{transform:scale(2.5);opacity:0}}
    @keyframes breathe{0%,100%{opacity:1}50%{opacity:.35}}
    @media (prefers-reduced-motion: reduce){.sweep,.orbit-a,.orbit-b,.pulse,.live{animation:none!important}}
  `;

  const defs = `
  <defs>
    <linearGradient id="hbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#08111D"/><stop offset=".52" stop-color="#070B13"/><stop offset="1" stop-color="#0C0817"/></linearGradient>
    <radialGradient id="hglowA" cx=".17" cy=".06" r=".8"><stop offset="0" stop-color="#00E5FF" stop-opacity=".17"/><stop offset=".58" stop-color="#00E5FF" stop-opacity="0"/></radialGradient>
    <radialGradient id="hglowB" cx=".82" cy=".72" r=".72"><stop offset="0" stop-color="#FF3FD8" stop-opacity=".16"/><stop offset=".55" stop-color="#FF3FD8" stop-opacity="0"/></radialGradient>
    <pattern id="hgrid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M 48 0 L 0 0 0 48" fill="none" stroke="#1A3A4A" stroke-opacity=".34" stroke-width="1"/></pattern>
    <radialGradient id="hgridFade" cx=".48" cy=".5" r=".76"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset=".68" stop-color="#fff" stop-opacity=".26"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <mask id="hgridMask"><rect width="${W}" height="${H}" fill="url(#hgridFade)"/></mask>
    <linearGradient id="htitle" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9BFBFF"/><stop offset=".52" stop-color="#28E7FA"/><stop offset="1" stop-color="#8DF5E3"/></linearGradient>
    <linearGradient id="hborder" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5CEBFF" stop-opacity=".55"/><stop offset=".5" stop-color="#35566E" stop-opacity=".5"/><stop offset="1" stop-color="#FF6BD6" stop-opacity=".5"/></linearGradient>
    <radialGradient id="horb" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="168"><stop offset="0" stop-color="#5CEBFF" stop-opacity=".15"/><stop offset=".62" stop-color="#5CEBFF" stop-opacity=".045"/><stop offset="1" stop-color="#5CEBFF" stop-opacity="0"/></radialGradient>
    <radialGradient id="hsweep" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="168"><stop offset="0" stop-color="#5CEBFF" stop-opacity=".34"/><stop offset=".55" stop-color="#5CEBFF" stop-opacity=".13"/><stop offset="1" stop-color="#5CEBFF" stop-opacity="0"/></radialGradient>
    <linearGradient id="hring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5CEBFF" stop-opacity=".9"/><stop offset=".55" stop-color="#2E7C92" stop-opacity=".55"/><stop offset="1" stop-color="#FF6BD6" stop-opacity=".65"/></linearGradient>
    <filter id="hglow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="5"/></filter>
    <clipPath id="hclip"><rect x="0" y="0" width="${W}" height="${H}" rx="30"/></clipPath>
  </defs>`;

  const body = `${defs}
  <g clip-path="url(#hclip)">
    <rect width="${W}" height="${H}" fill="url(#hbg)"/>
    <rect width="${W}" height="${H}" fill="url(#hgrid)" mask="url(#hgridMask)"/>
    <rect width="${W}" height="${H}" fill="url(#hglowA)"/>
    <rect width="${W}" height="${H}" fill="url(#hglowB)"/>

    <!-- brand -->
    <rect x="68" y="52" width="30" height="30" rx="9" fill="#5CEBFF" fill-opacity=".08" stroke="#5CEBFF" stroke-opacity=".5" stroke-width="1.2"/>
    <rect x="75" y="66" width="3.4" height="8" rx="1.7" fill="#5CEBFF"/>
    <rect x="81.3" y="61" width="3.4" height="13" rx="1.7" fill="#5CEBFF"/>
    <rect x="87.6" y="56" width="3.4" height="18" rx="1.7" fill="#5CEBFF"/>
    <text x="111" y="75" font-family="${SANS}" font-size="21" font-weight="700" letter-spacing="1.6" fill="${C.ink}">CGG888</text>
    <text x="211" y="74" font-family="${MONO}" font-size="12.5" letter-spacing="2.7" fill="#6F8CA3">SIGNAL DESK</text>
    <text x="1132" y="74" text-anchor="end" font-family="${MONO}" font-size="12" letter-spacing="2" fill="#5D7890">SINCE 2021</text>

    <!-- copy -->
    <text x="68" y="132" font-family="${MONO}" font-size="15" letter-spacing="2.6" fill="#62E6F3">IPTV · STREAMING · SELF-HOSTED</text>
    <text x="68" y="232" font-family="${CJK}" font-size="86" font-weight="800" letter-spacing=".5" fill="#F4FBFF">把<tspan fill="url(#htitle)">信号</tspan>，</text>
    <text x="68" y="328" font-family="${CJK}" font-size="86" font-weight="800" letter-spacing=".5" fill="#F4FBFF">搬回自己家<tspan fill="${C.magenta}">。</tspan></text>
    <text x="68" y="386" font-family="${SANS}" font-size="24" font-weight="600" fill="#D8E8F5">IPTV 网关 <tspan fill="#5D7890"> / </tspan> 播放器 <tspan fill="#5D7890"> / </tspan> 自托管工具</text>
    <text x="68" y="422" font-family="${CJK}" font-size="23" fill="#8FA8BF">代码全部公开，不接广告，不设账号墙。</text>

    <!-- signal instrument -->
    <text x="${cx}" y="37" text-anchor="middle" font-family="${MONO}" font-size="11.5" letter-spacing="3" fill="#6F8CA3">SIGNAL / ACQUIRED</text>
    ${ticks}
    <circle cx="${cx}" cy="${cy}" r="168" fill="url(#horb)"/>
    <circle cx="${cx}" cy="${cy}" r="168" fill="none" stroke="url(#hring)" stroke-width="1.5"/>
    <circle cx="${cx}" cy="${cy}" r="160" fill="none" stroke="#5CEBFF" stroke-opacity=".18" stroke-width="1" stroke-dasharray="2 10"/>
    <circle cx="${cx}" cy="${cy}" r="126" fill="none" stroke="#3B8EA5" stroke-opacity=".55" stroke-width="1" stroke-dasharray="4 7"/>
    <circle cx="${cx}" cy="${cy}" r="86" fill="none" stroke="#2A5B70" stroke-opacity=".9" stroke-width="1"/>
    <circle cx="${cx}" cy="${cy}" r="42" fill="#5CEBFF" fill-opacity=".04" stroke="#5CEBFF" stroke-opacity=".36" stroke-width="1"/>
    <line x1="${cx - 184}" y1="${cy}" x2="${cx + 184}" y2="${cy}" stroke="#2B5B6D" stroke-opacity=".5" stroke-width="1"/>
    <line x1="${cx}" y1="${cy - 184}" x2="${cx}" y2="${cy + 184}" stroke="#2B5B6D" stroke-opacity=".5" stroke-width="1"/>
    <g class="sweep">
      <path d="${wedge}" fill="url(#hsweep)"/>
      <line x1="${cx}" y1="${cy}" x2="${n1(leadX)}" y2="${n1(leadY)}" stroke="#5CEBFF" stroke-width="2.2" opacity=".9" filter="url(#hglow)"/>
      <line x1="${cx}" y1="${cy}" x2="${n1(leadX)}" y2="${n1(leadY)}" stroke="#B9FBFF" stroke-width="1.3" opacity=".95"/>
    </g>
    <g class="orbit-a">
      <circle cx="${cx + 126}" cy="${cy}" r="13" fill="#5CEBFF" opacity=".12"/>
      <circle cx="${cx + 126}" cy="${cy}" r="4.4" fill="#9BFBFF"/>
    </g>
    <g class="orbit-b">
      <circle cx="${cx}" cy="${cy - 86}" r="10" fill="#FF6BD6" opacity=".14"/>
      <circle cx="${cx}" cy="${cy - 86}" r="3.8" fill="#FF8BE0"/>
    </g>
    <circle class="pulse" cx="${cx}" cy="${cy}" r="27" fill="none" stroke="#5CEBFF" stroke-width="1.6"/>
    <circle class="pulse pulse2" cx="${cx}" cy="${cy}" r="27" fill="none" stroke="#5CEBFF" stroke-width="1.2"/>
    <circle cx="${cx}" cy="${cy}" r="16" fill="#07131C" stroke="#5CEBFF" stroke-opacity=".82" stroke-width="1.5"/>
    <circle cx="${cx}" cy="${cy}" r="16" fill="none" stroke="#5CEBFF" stroke-width="5" opacity=".22" filter="url(#hglow)"/>
    <circle cx="${cx}" cy="${cy}" r="5.6" fill="#EDFEFF"/>
    <text x="${cx}" y="457" text-anchor="middle" font-family="${MONO}" font-size="11.5" letter-spacing="3" fill="#6F8CA3">UPLINK · SELF-HOSTED</text>
  </g>
  <rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="29.25" fill="none" stroke="url(#hborder)" stroke-width="1.5"/>`;

  return svg(W, H, "CGG888 — 把信号，搬回自己家。", "深色信号台风格的个人横幅：CGG888，IPTV 网关、播放器与自托管工具。右侧是带扫描与脉冲动效的雷达。", body, css);
}

/* -------------------------------------------------------------- telemetry --- */

function levelFor(count, c) {
  if (!count) return 0;
  if (count <= c.p50) return 1;
  if (count <= c.p75) return 2;
  if (count <= c.p90) return 3;
  return 4;
}

function makeTelemetry(s) {
  const W = 1200, H = 640;
  const u = s.user, c = s.contributions;
  const date = (s.fetchedAt || "").slice(0, 10).replace(/-/g, ".");
  const range = `${c.first.replace(/-/g, ".")} — ${c.last.replace(/-/g, ".")}`;
  const levels = ["#101C2A", "#0B3A4B", "#086578", "#00A9BD", "#5FF4FF"];
  const weeks = s.calendar.weeks;
  const gx = 112, gy = 382, cell = 16, gap = 3.8, pitch = (1012 - cell) / (weeks.length - 1);
  let heat = "";
  let months = "";
  let prevMonth = -1;
  const mon = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  weeks.forEach((week, wi) => {
    const x = gx + wi * pitch;
    const firstDate = week.contributionDays[0] && week.contributionDays[0].date;
    if (firstDate) {
      const m = Number(firstDate.slice(5, 7)) - 1;
      if (m !== prevMonth) {
        months += `<text x="${n1(x)}" y="370" font-family="${MONO}" font-size="11" letter-spacing="1.2" fill="#60798F">${mon[m]}</text>`;
        prevMonth = m;
      }
    }
    for (const d of week.contributionDays) {
      const lv = levelFor(d.contributionCount, c);
      const y = gy + d.weekday * (cell + gap);
      heat += `<rect x="${n1(x)}" y="${n1(y)}" width="${cell}" height="${cell}" rx="3.6" fill="${levels[lv]}"><title>${d.date} · ${d.contributionCount} contributions</title></rect>`;
    }
  });
  const weekdayLabels = [[1, "MON"], [3, "WED"], [5, "FRI"]].map(([row, label]) =>
    `<text x="76" y="${n1(gy + row * (cell + gap) + 12)}" font-family="${MONO}" font-size="10.5" fill="#5C758B">${label}</text>`
  ).join("");
  const legend = levels.map((col, i) => `<rect x="${997 + i * 19}" y="326" width="14" height="14" rx="3.4" fill="${col}"/>`).join("");

  const defs = `
  <defs>
    <linearGradient id="tbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#08111C"/><stop offset=".6" stop-color="#080C14"/><stop offset="1" stop-color="#0C0A17"/></linearGradient>
    <radialGradient id="tglow" cx=".82" cy=".02" r=".62"><stop offset="0" stop-color="#00D9FF" stop-opacity=".12"/><stop offset=".6" stop-color="#00D9FF" stop-opacity="0"/></radialGradient>
    <linearGradient id="tnum" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#A9EFF8"/></linearGradient>
    <linearGradient id="tborder" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5CEBFF" stop-opacity=".55"/><stop offset=".55" stop-color="#244258" stop-opacity=".6"/><stop offset="1" stop-color="#FF6BD6" stop-opacity=".42"/></linearGradient>
    <clipPath id="tclip"><rect width="${W}" height="${H}" rx="28"/></clipPath>
  </defs>`;
  const css = `.live{animation:breathe 2.8s ease-in-out infinite}@keyframes breathe{0%,100%{opacity:1}50%{opacity:.3}}@media (prefers-reduced-motion: reduce){.live{animation:none!important}}`;
  const card = (x, w) => `<rect x="${x}" y="86" width="${w}" height="196" rx="20" fill="#0B1420" stroke="#1B3043" stroke-width="1.3"/>`;
  const small = (x, label, value, sub) => `
    <text x="${x + 24}" y="126" font-family="${MONO}" font-size="11.5" font-weight="700" letter-spacing="1.7" fill="#72C9D8">${label}</text>
    <text x="${x + 22}" y="217" font-family="${SANS}" font-size="66" font-weight="700" fill="url(#tnum)">${value}</text>
    <text x="${x + 24}" y="255" font-family="${CJK}" font-size="15" fill="#88A2B9">${sub}</text>`;

  const body = `${defs}
  <g clip-path="url(#tclip)">
    <rect width="${W}" height="${H}" fill="url(#tbg)"/>
    <rect width="${W}" height="${H}" fill="url(#tglow)"/>
    <text x="56" y="54" font-family="${MONO}" font-size="14" font-weight="700" letter-spacing="2.4" fill="#5CEBFF">01 / GITHUB TELEMETRY</text>
    <circle class="live" cx="969" cy="49" r="4" fill="#52F5A5"/>
    <text x="982" y="53.5" font-family="${MONO}" font-size="11.5" letter-spacing="1.6" fill="#7791A8">AUTO-SYNCED DAILY</text>

    ${card(48, 468)}
    <text x="76" y="126" font-family="${MONO}" font-size="12" font-weight="700" letter-spacing="2.1" fill="#72C9D8">CONTRIBUTIONS <tspan dx="12" font-family="${CJK}" font-size="15" font-weight="400" letter-spacing="0" fill="#7F9AB2">近 365 天</tspan></text>
    <text x="72" y="224" font-family="${SANS}" font-size="106" font-weight="700" letter-spacing="-1" fill="url(#tnum)">${fmt(c.total)}</text>
    <text x="76" y="260" font-family="${SANS}" font-size="17" fill="#88A2B9">${fmt(c.commits)} commits · ${c.activeDays} active days</text>

    ${card(532, 196)}
    ${small(532, "TOTAL STARS", fmt(u.totalStars), `${u.originalRepos} 个原创公开仓库`)}
    ${card(744, 196)}
    ${small(744, "CURRENT STREAK", String(c.currentStreak), `最长连续 ${c.longestStreak} 天`)}
    ${card(956, 196)}
    ${small(956, "FOLLOWERS", fmt(u.followers), `${fmt(u.publicRepos)} 个公开仓库`)}

    <rect x="48" y="302" width="1104" height="302" rx="20" fill="#09111B" stroke="#172A3B" stroke-width="1.3"/>
    <text x="76" y="338" font-family="${MONO}" font-size="12" font-weight="700" letter-spacing="2" fill="#72C9D8">CONTRIBUTION MATRIX</text>
    <text x="300" y="338" font-family="${CJK}" font-size="14.5" fill="#6F879D">过去一年，每一次提交都有迹可循</text>
    <text x="989" y="337" text-anchor="end" font-family="${MONO}" font-size="10.5" letter-spacing="1.2" fill="#60798F">LESS</text>
    ${legend}
    <text x="1124" y="337" text-anchor="end" font-family="${MONO}" font-size="10.5" letter-spacing="1.2" fill="#60798F">MORE</text>
    ${months}
    ${weekdayLabels}
    ${heat}
    <line x1="76" y1="546" x2="1124" y2="546" stroke="#1A2D3E" stroke-width="1"/>
    <text x="76" y="579" font-family="${MONO}" font-size="11.5" letter-spacing="1.4" fill="#60798F">WINDOW  ${range}</text>
    <text x="1124" y="579" text-anchor="end" font-family="${MONO}" font-size="11.5" letter-spacing="1.4" fill="#60798F">SOURCE  GITHUB GRAPHQL · ${date}</text>
  </g>
  <rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="27.25" fill="none" stroke="url(#tborder)" stroke-width="1.5"/>`;

  return svg(
    W, H,
    "CGG888 — GitHub 遥测面板",
    `过去一年 ${fmt(c.total)} 次贡献，${c.activeDays} 天有贡献，当前连续 ${c.currentStreak} 天，原创仓库共 ${fmt(u.totalStars)} 星；下方是贡献热力图。`,
    body, css
  );
}

/* ---------------------------------------------------------- project cards --- */

function makeProjectCard(p, index) {
  const W = 1200, H = 560;
  const first = index === 0;
  const accent = first ? "#5CEBFF" : "#FF6BD6";
  const accent2 = first ? "#2D8CFF" : "#9D6BFF";
  const flip = !first;
  const textX = flip ? 640 : 64;
  const frameX = flip ? 52 : 600;
  const frameY = 114, fw = 548, fh = 332, chrome = 34;
  const shot = fs.readFileSync(path.join(ROOT, "docs", p.cover)).toString("base64");
  const display = p.display || String(p.name).replace(/_/g, " ");
  const cn = p.cn || "";
  const role = p.role || "";
  const MAXW = 500;
  const titleSize = Math.max(40, Math.min(72, Math.floor(MAXW / (textW(display, 1) || 1))));
  const desc1 = p.tagline || "";
  const desc2 = p.sub || "";
  const chips = (p.chips || []).slice(0, 4);
  const desc1Lines = wrapText(desc1, 24, MAXW).slice(0, 2);
  const desc2Lines = wrapText(desc2, 19, MAXW).slice(0, 2);
  const y1 = 200;
  const y2 = y1 + desc1Lines.length * 32 + 4;
  const chipY = y2 + desc2Lines.length * 26 + 14;
  let chipX = textX;
  let chipSvg = "";
  for (const label of chips) {
    const cw = Math.ceil(textW(label, 15, false) + 28);
    chipSvg += `<rect x="${chipX}" y="${chipY}" width="${cw}" height="32" rx="16" fill="${accent}" fill-opacity=".085" stroke="${accent}" stroke-opacity=".32" stroke-width="1"/><text x="${chipX + 14}" y="${chipY + 21.5}" font-family="${SANS}" font-size="15" font-weight="600" fill="#D5E6F5">${esc(label)}</text>`;
    chipX += cw + 9;
  }
  const stats = [
    ["STARS", fmt(p.stars)],
    ["FORKS", fmt(p.forks)],
    ["RELEASE", p.release || "—"],
    ["STACK", p.lang || "—"],
  ];
  const offsets = [0, 96, 190, 326];
  let statsSvg = "";
  stats.forEach(([label, value], i) => {
    const x = textX + offsets[i];
    statsSvg += `<text x="${x}" y="404" font-family="${MONO}" font-size="11.5" font-weight="700" letter-spacing="1.7" fill="#7893AB">${label}</text><text x="${x}" y="444" font-family="${SANS}" font-size="${i === 3 ? 28 : 30}" font-weight="700" fill="#F0F9FF">${esc(value)}</text>`;
    if (i > 0) statsSvg += `<line x1="${x - 13}" y1="387" x2="${x - 13}" y2="450" stroke="#1D3347" stroke-width="1"/>`;
  });
  const rot = flip ? -2 : 2;
  const backX = frameX + (flip ? -14 : 14);
  const backY = frameY - 14;
  const chromeTitle = (p.slug || String(p.name).replace(/_/g, "")).toUpperCase() + (p.lang ? " · " + String(p.lang).toUpperCase() : "");

  const defs = `
  <defs>
    <linearGradient id="pbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#08111D"/><stop offset=".56" stop-color="#080C14"/><stop offset="1" stop-color="#0B0915"/></linearGradient>
    <radialGradient id="pglow" gradientUnits="userSpaceOnUse" cx="${frameX + fw / 2}" cy="280" r="330"><stop offset="0" stop-color="${accent}" stop-opacity=".2"/><stop offset=".55" stop-color="${accent}" stop-opacity=".06"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
    <radialGradient id="pglow2" cx=".1" cy=".05" r=".55"><stop offset="0" stop-color="${accent2}" stop-opacity=".09"/><stop offset="1" stop-color="${accent2}" stop-opacity="0"/></radialGradient>
    <linearGradient id="pborder" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${accent}" stop-opacity=".52"/><stop offset=".5" stop-color="#244258" stop-opacity=".55"/><stop offset="1" stop-color="${accent2}" stop-opacity=".42"/></linearGradient>
    <linearGradient id="pbtn" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${accent}"/><stop offset="1" stop-color="${first ? "#7AF5CF" : "#FF9BDF"}"/></linearGradient>
    <filter id="pshadow" x="-30%" y="-30%" width="160%" height="180%"><feGaussianBlur stdDeviation="14"/></filter>
    <clipPath id="pshot"><rect x="${frameX}" y="${frameY}" width="${fw}" height="${fh}" rx="18"/></clipPath>
    <clipPath id="pclip"><rect width="${W}" height="${H}" rx="28"/></clipPath>
  </defs>`;

  const body = `${defs}
  <g clip-path="url(#pclip)">
    <rect width="${W}" height="${H}" fill="url(#pbg)"/>
    <rect width="${W}" height="${H}" fill="url(#pglow)"/>
    <rect width="${W}" height="${H}" fill="url(#pglow2)"/>

    <text x="${textX}" y="68" font-family="${MONO}" font-size="13" font-weight="700" letter-spacing="2.2" fill="${accent}">FEATURED PROJECT / 0${index + 1}</text>
    <text x="${textX + 500}" y="68" text-anchor="end" font-family="${SANS}" font-size="14" letter-spacing="1" fill="#7893AB">${esc(cn ? cn + " · " + role : role)}</text>
    <text x="${textX - 2}" y="148" font-family="${SANS}" font-size="${titleSize}" font-weight="700" letter-spacing="-.4" fill="#F4FBFF">${esc(display)}</text>
    ${desc1Lines.map((l, i) => `<text x="${textX}" y="${y1 + i * 32}" font-family="${CJK}" font-size="24" font-weight="700" fill="#DCEBFA">${esc(l)}</text>`).join("\n    ")}
    ${desc2Lines.map((l, i) => `<text x="${textX}" y="${y2 + i * 26}" font-family="${SANS}" font-size="19" fill="#8FA8BF">${esc(l)}</text>`).join("\n    ")}
    ${chipSvg}
    ${statsSvg}
    <rect x="${textX}" y="474" width="238" height="48" rx="24" fill="url(#pbtn)"/>
    <text x="${textX + 119}" y="503.5" text-anchor="middle" font-family="${SANS}" font-size="15" font-weight="700" letter-spacing="1.35" fill="#051018">VIEW ON GITHUB ↗</text>

    <!-- stacked window, then the real screenshot -->
    <rect x="${backX}" y="${backY}" width="${fw}" height="${fh}" rx="20" fill="#0B1523" stroke="${accent}" stroke-opacity=".22" stroke-width="1.3" transform="rotate(${rot} ${backX + fw / 2} ${backY + fh / 2})"/>
    <rect x="${frameX + 6}" y="${frameY + 18}" width="${fw}" height="${fh}" rx="20" fill="#000" opacity=".55" filter="url(#pshadow)"/>
    <g clip-path="url(#pshot)">
      <rect x="${frameX}" y="${frameY}" width="${fw}" height="${fh}" fill="#0D1623"/>
      <rect x="${frameX}" y="${frameY}" width="${fw}" height="${chrome}" fill="#101C2C"/>
      <circle cx="${frameX + 19}" cy="${frameY + 17}" r="4.3" fill="#FF5F57"/>
      <circle cx="${frameX + 34}" cy="${frameY + 17}" r="4.3" fill="#FEBC2E"/>
      <circle cx="${frameX + 49}" cy="${frameY + 17}" r="4.3" fill="#28C840"/>
      <text x="${frameX + fw / 2}" y="${frameY + 21.5}" text-anchor="middle" font-family="${MONO}" font-size="10.5" letter-spacing="1.3" fill="#7893AB">${chromeTitle}</text>
      <image x="${frameX}" y="${frameY + chrome}" width="${fw}" height="${fh - chrome}" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/webp;base64,${shot}"/>
    </g>
    <rect x="${frameX}" y="${frameY}" width="${fw}" height="${fh}" rx="18" fill="none" stroke="#2B455B" stroke-width="1.5"/>
    <line x1="${frameX + 19}" y1="${frameY + 1}" x2="${frameX + fw - 19}" y2="${frameY + 1}" stroke="${accent}" stroke-opacity=".5" stroke-width="1"/>
  </g>
  <rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="27.25" fill="none" stroke="url(#pborder)" stroke-width="1.5"/>`;

  return svg(
    W, H,
    `${display}${cn ? "（" + cn + "）" : ""} — 精选项目`,
    `${display} 项目展示卡：${desc1} 包含真实界面截图，${p.stars} stars，${p.forks} forks，${p.release || "最新版本"}。`,
    body
  );
}

/* ---------------------------------------------------------------- now card --- */

function makeNow(projects) {
  const W = 1200, H = 300;
  const first = projects[0] || {};
  const second = projects[1] || {};
  const cols = [
    {
      tag: "01 / GATEWAY",
      accent: C.cyan,
      title: first.display || first.name || "OmniIPTV Engine",
      titleSize: 28,
      lines: ["把运营商的组播和单播，", "变成任何播放器都能打开的流。"],
    },
    {
      tag: "02 / PLAYER",
      accent: C.magenta,
      title: second.display || second.name || "SrcBox",
      titleSize: 34,
      lines: ["把播放器做成", "不需要说明书的东西。"],
    },
    {
      tag: "03 / SELF-HOSTED",
      accent: C.green,
      title: "搬回自己家",
      titleSize: 32,
      lines: ["反代、内网穿透、媒体库、", "监控——做了一半，还在搬。"],
    },
  ];
  const defs = `
  <defs>
    <linearGradient id="nbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#08111C"/><stop offset=".6" stop-color="#080C14"/><stop offset="1" stop-color="#0B0A16"/></linearGradient>
    <linearGradient id="nborder" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5CEBFF" stop-opacity=".48"/><stop offset=".5" stop-color="#244258" stop-opacity=".55"/><stop offset="1" stop-color="#FF6BD6" stop-opacity=".4"/></linearGradient>
    <clipPath id="nclip"><rect width="${W}" height="${H}" rx="28"/></clipPath>
  </defs>`;
  let cells = "";
  cols.forEach((col, i) => {
    const x = 56 + i * 370;
    const w = 348;
    cells += `
      <rect x="${x}" y="82" width="${w}" height="182" rx="18" fill="#0B1420" stroke="#1A2E41" stroke-width="1.3"/>
      <rect x="${x + 24}" y="82" width="44" height="2" rx="1" fill="${col.accent}" opacity=".8"/>
      <circle cx="${x + w - 27}" cy="111" r="3.4" fill="${col.accent}"/>
      <circle cx="${x + w - 27}" cy="111" r="7.5" fill="${col.accent}" opacity=".12"/>
      <text x="${x + 24}" y="122" font-family="${MONO}" font-size="12" font-weight="700" letter-spacing="1.9" fill="${col.accent}">${col.tag}</text>
      <text x="${x + 24}" y="170" font-family="${SANS}" font-size="${col.titleSize}" font-weight="700" fill="#F1FAFF">${esc(col.title)}</text>
      <text x="${x + 24}" y="211" font-family="${CJK}" font-size="19" fill="#A9BFD3">${esc(col.lines[0])}</text>
      <text x="${x + 24}" y="241" font-family="${CJK}" font-size="19" fill="#A9BFD3">${esc(col.lines[1])}</text>`;
  });
  const body = `${defs}
  <g clip-path="url(#nclip)">
    <rect width="${W}" height="${H}" fill="url(#nbg)"/>
    <text x="56" y="55" font-family="${MONO}" font-size="14" font-weight="700" letter-spacing="2.4" fill="#5CEBFF">05 / NOW · 正在发生</text>
    <text x="1144" y="54" text-anchor="end" font-family="${MONO}" font-size="11.5" letter-spacing="1.8" fill="#6F879D">STATUS · IN PROGRESS</text>
    ${cells}
  </g>
  <rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="27.25" fill="none" stroke="url(#nborder)" stroke-width="1.5"/>`;
  return svg(W, H, "现在在做什么", "三栏近况：OmniIPTV Engine 把运营商的组播和单播转成 HTTP 流；SrcBox 把播放器做成不需要说明书的东西；自托管那套还在搬。", body);
}

/* ----------------------------------------------------------- sponsor card --- */

function makeSponsor() {
  const W = 1200, H = 256;
  const defs = `
  <defs>
    <linearGradient id="sbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B101C"/><stop offset=".55" stop-color="#0B0A15"/><stop offset="1" stop-color="#140A1B"/></linearGradient>
    <radialGradient id="sglowA" cx=".84" cy=".5" r=".45"><stop offset="0" stop-color="#FF4FD0" stop-opacity=".22"/><stop offset="1" stop-color="#FF4FD0" stop-opacity="0"/></radialGradient>
    <radialGradient id="sglowB" cx=".04" cy=".15" r=".55"><stop offset="0" stop-color="#5CEBFF" stop-opacity=".1"/><stop offset="1" stop-color="#5CEBFF" stop-opacity="0"/></radialGradient>
    <linearGradient id="sbtn" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF8BE0"/><stop offset=".5" stop-color="#FF63D2"/><stop offset="1" stop-color="#9E8CFF"/></linearGradient>
    <linearGradient id="sborder" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5CEBFF" stop-opacity=".48"/><stop offset=".55" stop-color="#42324F" stop-opacity=".6"/><stop offset="1" stop-color="#FF6BD6" stop-opacity=".62"/></linearGradient>
    <clipPath id="sclip"><rect width="${W}" height="${H}" rx="28"/></clipPath>
  </defs>`;
  const body = `${defs}
  <g clip-path="url(#sclip)">
    <rect width="${W}" height="${H}" fill="url(#sbg)"/>
    <rect width="${W}" height="${H}" fill="url(#sglowA)"/>
    <rect width="${W}" height="${H}" fill="url(#sglowB)"/>
    <text x="64" y="62" font-family="${MONO}" font-size="13" font-weight="700" letter-spacing="2.6" fill="#FF8BE0">SUPPORT THE SIGNAL</text>
    <text x="62" y="128" font-family="${CJK}" font-size="46" font-weight="800" letter-spacing=".5" fill="#F7FAFF">觉得有用？请我喝杯茶。</text>
    <text x="64" y="174" font-family="${CJK}" font-size="21" fill="#9CB1C6">不接广告，不做会员。如果这些小工具帮到了你，可以请我喝杯茶。</text>
    <text x="64" y="210" font-family="${MONO}" font-size="12" letter-spacing="1.8" fill="#6F879D">OPEN SOURCE · SELF-HOSTED · NO ADS</text>

    <!-- line-art tea cup -->
    <g fill="none" stroke="#FF8BE0" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" opacity=".9">
      <path d="M795 112 H872 V148 C872 164 860 176 845 176 H822 C807 176 795 164 795 148 Z"/>
      <path d="M872 124 H885 C899 124 899 147 885 147 H872"/>
      <path d="M812 98 C804 88 818 84 811 73"/>
      <path d="M832 98 C824 88 838 84 831 73"/>
      <path d="M852 98 C844 88 858 84 851 73"/>
      <path d="M784 184 H884" stroke-opacity=".55"/>
    </g>

    <rect x="930" y="96" width="214" height="58" rx="29" fill="url(#sbtn)"/>
    <text x="1037" y="130.5" text-anchor="middle" font-family="${SANS}" font-size="18" font-weight="700" letter-spacing=".8" fill="#160715">前往赞助页 ↗</text>
    <text x="1037" y="187" text-anchor="middle" font-family="${MONO}" font-size="13.5" letter-spacing="1.6" fill="#B09AC2">mtoo.vip/sponsor</text>
  </g>
  <rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="27.25" fill="none" stroke="url(#sborder)" stroke-width="1.5"/>`;
  return svg(W, H, "觉得有用？请我喝杯茶。", "赞助 CGG888：不接广告，不做会员。点击前往 mtoo.vip/sponsor 赞助页。", body);
}

/* ------------------------------------------------------------------- main --- */

(async function main() {
  console.log("profile assets — " + (TELEMETRY_ONLY ? "telemetry only" : OFFLINE ? "offline redraw" : "live refresh"));
  const s = await loadSnapshot();
  if (CARDS_ONLY) {
    const dir = OUT_EXPLICIT ? TELEMETRY_OUT : OUT;
    fs.mkdirSync(dir, { recursive: true });
    const projects = JSON.parse(fs.readFileSync(PROJECTS, "utf8")).pinned || [];
    const live = new Map((s.topRepos || []).map((r) => [r.name, r]));
    for (const [i, p] of projects.entries()) {
      const hit = live.get(p.name);
      if (hit) {
        p.stars = hit.stargazerCount;
        p.forks = hit.forkCount;
      }
      try {
        p.release = (await fetchLatestRelease(p.name)) || p.release;
      } catch (e) {
        console.warn("  release lookup failed for " + p.name + " (" + e.message + ") — keeping " + (p.release || "—"));
      }
      const slug = p.slug || String(p.name).toLowerCase().replace(/[^a-z0-9]+/g, "");
      const file = `project-${slug}.svg`;
      fs.writeFileSync(path.join(dir, file), makeProjectCard(p, i));
      console.log("  card → " + path.join(dir, file) + `  (${fmt(p.stars)} stars · ${p.forks} forks · ${p.release})`);
    }
    return;
  }
  if (TELEMETRY_ONLY) {
    fs.mkdirSync(path.dirname(TELEMETRY_OUT), { recursive: true });
    fs.writeFileSync(TELEMETRY_OUT, makeTelemetry(s));
    console.log("  telemetry → " + TELEMETRY_OUT + " (" + fs.statSync(TELEMETRY_OUT).size + " bytes)");
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  const written = [];
  const put = (rel, content) => { write(rel, content); written.push(rel); };
  put("hero.svg", makeHero());
  for (const b of BUTTONS) put(b.file, makeButton(b));
  for (const [file, label, color] of TECH) put("tech/" + file, makeTech(label, color).svg);
  put("telemetry.svg", makeTelemetry(s));
  const projects = JSON.parse(fs.readFileSync(PROJECTS, "utf8")).pinned || [];
  put("now.svg", makeNow(projects));
  put("sponsor.svg", makeSponsor());
  projects.forEach((p, i) => {
    const slug = p.slug || String(p.name).toLowerCase().replace(/[^a-z0-9]+/g, "");
    put(`project-${slug}.svg`, makeProjectCard(p, i));
  });
  console.log("  wrote " + written.length + " SVG assets to docs/assets/profile/");
  for (const rel of written) {
    const st = fs.statSync(path.join(OUT, rel));
    if (st.size > 12000 || rel === "hero.svg" || rel === "telemetry.svg") console.log("   " + String(st.size).padStart(8) + "  " + rel);
  }
})().catch((e) => {
  console.error("FAIL: " + (e && e.stack || e));
  process.exit(1);
});
