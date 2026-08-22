import fs from "node:fs";

const s = fs.readFileSync(`${process.env.TEMP}/v.js`, "utf8");

const needles = [
  "createRouter",
  "vue-router",
  "createApp",
  "createWebHistory",
  "createWebHashHistory",
  "mount(",
  "#app",
  "getElementById",
  "querySelector",
  "/api/",
  "localhost",
  "pathname",
  "BASE_URL",
  "import.meta",
];

for (const k of needles) {
  const i = s.indexOf(k);
  if (i < 0) {
    console.log(`NO  ${k}`);
    continue;
  }
  console.log(`YES ${k} @${i} :: ${JSON.stringify(s.slice(i, i + 80))}`);
}

const assets = [...s.matchAll(/\/assets\/[A-Za-z0-9._-]+/g)].map((m) => m[0]);
console.log("unique /assets refs:", [...new Set(assets)]);
