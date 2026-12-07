// 自动生成 app-bundle.js，并同步 index.html 的 ?v= 版本号（内容变则 hash 变）。
// 用法：修改任何 app-vN.js / compat / telemetry 等源码后运行：node design/build-bundles.js
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
const ORDER = require("./bundle-order.json");
// The Edge report and the scores page use the same difficulty model source.
const sharedRoot = path.join(ROOT, "supabase/functions/_shared");
fs.mkdirSync(sharedRoot, { recursive: true });
const worthSource = fs.readFileSync(path.join(ROOT, "score-worth-model.js"), "utf8");
fs.writeFileSync(path.join(sharedRoot, "score-worth-model.js"), worthSource.replace("(function () {", "(function (window) {").replace(/\}\)\(\);\s*$/, "})(typeof window === 'undefined' ? globalThis : window);\n"));

const missing = ORDER.filter((f) => !fs.existsSync(path.join(ROOT, f)));
if (missing.length) {
  console.error("缺失源文件，中止：", missing.join(", "));
  process.exit(1);
}

const parts = ORDER.map((f) => {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8");
  return "/* ===== " + f + " ===== */\n" + src;
});
const bundle =
  "/*! app-bundle.js · 自动生成,勿手改 —— 改源码后运行: node design/build-bundles.js\n" +
  "   来源顺序: " + ORDER.join(", ") + " */\n" +
  parts.join("\n");

const hash = crypto.createHash("md5").update(bundle).digest("hex").slice(0, 10);
fs.writeFileSync(path.join(ROOT, "app-bundle.js"), bundle);

const htmlPath = path.join(ROOT, "index.html");
let html = fs.readFileSync(htmlPath, "utf8");
html = html.replace(/<script src="\.\/app-bundle\.js\?v=[^"\s]+"/, '<script src="./app-bundle.js?v=' + hash + '"');
// Standalone features also need a fresh URL whenever their source changes.
html = html.replace(/(<script src="\.\/)([^"?\s]+\.js)\?v=[^"\s]+/g, (match, prefix, file) => {
  const source = fs.readFileSync(path.join(ROOT, file));
  const version = crypto.createHash("md5").update(source).digest("hex").slice(0, 10);
  return prefix + file + "?v=" + version;
});
html = html.replace(/(href="\.\/pwa-install\.css)\?v=[^"\s]+/g, (match, prefix) => prefix + '?v=' + crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, 'pwa-install.css'))).digest('hex').slice(0, 10));
html = html.replace(/(href="\.\/appearance-studio\.css)\?v=[^"\s]+/g, '$1?v=' + crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT,'appearance-studio.css'))).digest('hex').slice(0,10));
html = html.replace(/(href="\.\/page-display-goals\.css)\?v=[^"\s]+/g, '$1?v=' + crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT,'page-display-goals.css'))).digest('hex').slice(0,10));
html = html.replace(/(href="\.\/first-run-setup\.css)\?v=[^"\s]+/g, '$1?v=' + crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT,'first-run-setup.css'))).digest('hex').slice(0,10));
html = html.replace(/(href="\.\/layout-cohesion\.css)\?v=[^"\s]+/g, '$1?v=' + crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT,'layout-cohesion.css'))).digest('hex').slice(0,10));
const typeHash = crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, 'typography.css'))).digest('hex').slice(0, 10);
html = html.replace(/(href="\.\/typography\.css)\?v=[^"\s]+/g, '$1?v=' + typeHash);
const setupCssHash = crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, 'first-run-setup.css'))).digest('hex').slice(0, 10);
html = html.replace(/(href="\.\/first-run-setup\.css)\?v=[^"\s]+/g, '$1?v=' + setupCssHash);
const adminPath = path.join(ROOT, 'api/mg-ui.js');
fs.writeFileSync(adminPath, fs.readFileSync(adminPath, 'utf8').replace(/(href="\/typography\.css)\?v=[^"\s]+/g, '$1?v=' + typeHash));
fs.writeFileSync(htmlPath, html);
const gatewayPath = path.join(ROOT, 'api/mg.js');
fs.writeFileSync(gatewayPath, fs.readFileSync(gatewayPath, 'utf8').replace(/(src="\/)((?:public-assets|notice-(?:media|embed|layout))\.js)\?v=[^"\s]+/g, (match, prefix, file) => prefix + file + '?v=' + crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, file))).digest('hex').slice(0, 10)));

console.log("app-bundle.js 已生成 (" + Math.round(bundle.length / 1024) + " KB)，hash=" + hash);
console.log("index.html 的 ?v= 已同步");
