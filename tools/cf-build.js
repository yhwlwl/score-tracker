// 构建 Cloudflare Pages 部署目录 deploy/
// 先运行 node design/build-bundles.js
// api/mg.js 为 Vercel 与 Cloudflare 共用;勿在 api/ 下新增同名异后缀文件(如 mg.mjs)——Vercel 函数路由会报路径冲突（确保 app-bundle.js 最新），再运行本脚本
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
// A production wallet UI must not ship against old, unmetered Edge functions.
const OUT = path.join(ROOT, "deploy");
if(process.env.CF_PAGES_BRANCH==='main'){for(const check of ['check-ai-release-backend.mjs','check-achievement-release-backend.mjs'])require('node:child_process').execFileSync(process.execPath,[path.join(ROOT,'tools',check)],{cwd:ROOT,stdio:'inherit'});}
const FILES = [
  "first-run-setup.css",
  "first-run-setup.js",
  "setup-preferences-guide.js",
  "index.html",
  "achievement-ui.js",
  "achievement-ui.css",
  "achievement-app.js",
  "centenary-release.js",
  "supabase/functions/_shared/achievement-catalog.js",
  "styles.css",
  "appearance-studio.css",
  "appearance-studio.js",
  "first-run-setup.css",
  "first-run-setup.js",
  "setup-preferences-guide.js",
  "typography.css",
  "mobile-fix.css",
  "pwa-install.js",
  "pwa-install.css",
  "manifest.webmanifest",
  "sw.js",
  "pwa-icon-192.png",
  "pwa-icon-512.png",
  "app-bundle.js",
  "public-assets.js",
  "notice-media.js",
  "notice-layout.js",
  "notice-embed.js",
  "community-qr-20261024.jpg",
  "vision-image-prep.js",
  "natural-entry.js",
  "feature-vote.js",
  "app-v36.js",
  "app-v37.js",
  "app-v38.js",
  "exam-record-sort.js",
  "page-display.js",
  "analysis-navigation.js",
  "analysis-density.js",
  "supabase/functions/_shared/exam-goals.js",
  "exam-goal-lifecycle.js",
  "exam-entry-compact.js",
  "exam-goal-review.js",
  "page-display-goals.css",
  "study-planner-promo.webp",
  "robots.txt",
  "_headers",
  "_redirects",
];

const missing = FILES.filter((f) => !fs.existsSync(path.join(ROOT, f)));
if (missing.length) {
  console.error("缺失文件，先运行 node design/build-bundles.js：", missing.join(", "));
  process.exit(1);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, "functions"), { recursive: true });
fs.mkdirSync(path.join(OUT, "api"), { recursive: true });

for (const f of FILES) { fs.mkdirSync(path.dirname(path.join(OUT,f)),{recursive:true}); fs.copyFileSync(path.join(ROOT,f),path.join(OUT,f)); }
if (fs.existsSync(path.join(ROOT, 'vendor'))) fs.cpSync(path.join(ROOT, 'vendor'), path.join(OUT, 'vendor'), { recursive: true });
if (fs.existsSync(path.join(ROOT, 'assets'))) fs.cpSync(path.join(ROOT, 'assets'), path.join(OUT, 'assets'), { recursive: true });
if (fs.existsSync(path.join(ROOT, 'appearance-qa'))) fs.cpSync(path.join(ROOT, 'appearance-qa'), path.join(OUT, 'appearance-qa'), { recursive: true });
for (const qa of ['paper-record-flow-qa','paper-entry-only-qa','question-type-qa','question-type-analysis-qa','setup-guide-qa','admin-growth-qa']) {
  if (fs.existsSync(path.join(ROOT,'design',qa))) fs.cpSync(path.join(ROOT,'design',qa),path.join(OUT,'design',qa),{recursive:true});
}
fs.cpSync(path.join(ROOT, 'design/community-invite-qa'), path.join(OUT, 'design/community-invite-qa'), { recursive: true });
if(fs.existsSync(path.join(ROOT,'design/backup-import-qa'))) fs.cpSync(path.join(ROOT,'design/backup-import-qa'),path.join(OUT,'design/backup-import-qa'),{recursive:true});
for (const f of ['notice-media.js', 'release-notices.js', 'community.js']) fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));
fs.copyFileSync(path.join(ROOT, "functions/mg.js"), path.join(OUT, "functions/mg.js"));
fs.copyFileSync(path.join(ROOT, "api/mg.js"), path.join(OUT, "api/mg.js"));
fs.copyFileSync(path.join(ROOT, "api/mg-ui.js"), path.join(OUT, "api/mg-ui.js"));
fs.mkdirSync(path.join(OUT, "functions/api"), { recursive: true });
fs.mkdirSync(path.join(OUT, "server"), { recursive: true });
fs.copyFileSync(path.join(ROOT, "functions/api/[endpoint].js"), path.join(OUT, "functions/api/[endpoint].js"));
fs.copyFileSync(path.join(ROOT, "server/same-origin-api.js"), path.join(OUT, "server/same-origin-api.js"));
fs.writeFileSync(path.join(OUT, "_routes.json"), JSON.stringify({
  version: 1, include: ["/api/*", "/mg", "/mg/*"], exclude: [],
}, null, 2) + "\n");

console.log("deploy/ 已生成：" + FILES.length + " 个静态文件 + /mg 和 /api 同域函数");
