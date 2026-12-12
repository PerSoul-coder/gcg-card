#!/usr/bin/env node
/* 应用脚本构建：TypeScript ESM 依赖图 → IIFE 包。
 *
 *   node scripts/build-app.mjs
 *
 * 产物：
 *   dist/app.js     供 deck-viewer.html 与单文件版共用（内含全部功能）
 *   dist/replay.js  对局回放独立页（replay.html 用；不进单文件，见 docs/ENHANCEMENT.md）
 *
 * 为什么打成一个 IIFE 而不是多个模块：单 HTML 需要把脚本内联进 <script>，
 * 而 <script type="module"> 在 file:// 下受 CORS 限制、内联模块也无法用相对路径
 * 引资源。IIFE 是"能在 file:// 双击打开"的最简形式。
 * 源码本身是标准 ESM，模块边界不受这个打包格式影响。 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { APP_ENTRY } from "./sources.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "dist");
const CACHE_DIR = path.join(OUT_DIR, ".cache");

fs.mkdirSync(CACHE_DIR, { recursive: true });

const readIfExists = (p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "");

/** 收集参与打包的所有文件（src / gi-data / vendor 下的 TS/JS 资产），用于判断缓存是否失效。 */
function collect(dir, exts = [".ts", ".js"]) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, name.name);
    if (name.isDirectory()) out.push(...collect(p, exts));
    else if (exts.some((e) => name.name.endsWith(e))) out.push(p);
  }
  return out;
}

const inputs = [
  ...collect(path.join(ROOT, "src")),
  ...collect(path.join(ROOT, "gi-data"), [".js"]),
  ...collect(path.join(ROOT, "vendor"), [".js"]),
].sort();
/* 指纹必须含构建脚本自身：只看输入文件时，改 target/minify 等打包参数
   不会失效缓存，产物永远是旧参数的（DESIGN §16.3 同款坑） */
const SELF = path.join(ROOT, "scripts", "build-app.mjs");
const fingerprint = crypto
  .createHash("md5")
  .update(inputs.map((p) => p + ":" + fs.statSync(p).mtimeMs).join("|") +
    "|" + SELF + ":" + fs.statSync(SELF).mtimeMs)
  .digest("hex");

async function buildEntry({ entry, bundle, out, label }) {
  const stampPath = path.join(CACHE_DIR, `stamp-${label}`);
  if (readIfExists(stampPath) === fingerprint && fs.existsSync(bundle)) {
    console.log(`dist/${path.basename(out)} 缓存命中（${(Buffer.byteLength(readIfExists(bundle)) / 1024).toFixed(1)} KB）`);
  } else {
    const result = await esbuild.build({
      entryPoints: [path.join(ROOT, entry)],
      bundle: true,
      format: "iife",
      /* es2019 而非 es2022：class fields / ?. / ?? 会被向下转译，老 WebView
         （解析器不支持 es2022 语法）至少还能整包求值；运行时 API 只用了
         flatMap 一档（Chrome 69+/Safari 12+），无需 polyfill。 */
      target: ["es2019"],
      charset: "utf8",
      minify: false,
      legalComments: "none",
      write: false,
      logLevel: "silent",
    });
    if (!result.outputFiles || !result.outputFiles[0]) throw new Error(`esbuild 未产出 ${entry}`);
    fs.writeFileSync(bundle, result.outputFiles[0].text, "utf8");
    fs.writeFileSync(stampPath, fingerprint, "utf8");
    console.log(`dist/${path.basename(out)} ${(Buffer.byteLength(result.outputFiles[0].text) / 1024).toFixed(1)} KB`);
  }
  fs.copyFileSync(bundle, out);
}

await buildEntry({
  entry: APP_ENTRY, label: "app",
  bundle: path.join(CACHE_DIR, "app.bundle.js"),
  out: path.join(OUT_DIR, "app.js"),
});
/* 对局回放是独立页（replay.html）的入口：它只依赖少量纯函数，与主应用不共享产物
   ——单文件版因此不为回放付出体积。 */
if (fs.existsSync(path.join(ROOT, "src/replay.ts"))) {
  await buildEntry({
    entry: "src/replay.ts", label: "replay",
    bundle: path.join(CACHE_DIR, "replay.bundle.js"),
    out: path.join(OUT_DIR, "replay.js"),
  });
}
