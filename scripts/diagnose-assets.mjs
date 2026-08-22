/**
 * Asset loading RCA for Publy /p/<slug> reverse proxy.
 * Compares container → backend proxy → Next /p edge (raw vs launched).
 */
const api = process.env.PUBLY_API_URL ?? "http://localhost:4000";
const app = process.env.PUBLIC_APP_BASE_URL ?? "http://localhost:3000";
const slug = process.argv[2] ?? "app-f36b7298";

async function probe(label, url, init = {}) {
  try {
    const res = await fetch(url, {
      redirect: "manual",
      ...init,
      headers: {
        ...(init.headers ?? {}),
        "cache-control": "no-cache",
      },
    });
    const buf = Buffer.from(await res.arrayBuffer());
    const type = res.headers.get("content-type") ?? "";
    const encoding = res.headers.get("content-encoding") ?? "";
    const head = buf.subarray(0, 120).toString("utf8").replace(/\s+/g, " ");
    return {
      label,
      url,
      status: res.status,
      type,
      encoding,
      size: buf.length,
      location: res.headers.get("location"),
      head,
      body: buf.toString("utf8"),
    };
  } catch (error) {
    return {
      label,
      url,
      status: "ERR",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function extractAssets(html) {
  const refs = [];
  for (const m of html.matchAll(
    /\b(?:src|href)=["']([^"']+\.(?:css|js|mjs|svg|ico|png|jpg|jpeg|webp|avif|woff2?))["']/gi,
  )) {
    refs.push(m[1]);
  }
  return [...new Set(refs)];
}

function print(row) {
  if (row.error) {
    console.log(`✗ ${row.label}: ${row.error}`);
    return;
  }
  console.log(
    `${row.status} ${String(row.size).padStart(7)}  ${(row.type || "-").padEnd(28)} ${row.label}`,
  );
  if (row.location) console.log(`    → ${row.location}`);
  if (row.head) console.log(`    ${row.head.slice(0, 100)}`);
}

const cookie = `publy_launch_${slug}=1`;

console.log(`\n=== RCA: ${slug} ===\n`);

const share = await (await fetch(`${api}/share/${slug}`)).json();
const port = share.deployment?.hostPort;
const framework = share.project?.framework;
console.log(`framework=${framework} hostPort=${port} status=${share.deployment?.status}`);
console.log(`targetUrl=${share.targetUrl}`);
console.log("");

console.log("--- 1) Document responses ---");
const docs = [
  await probe("container /", `http://127.0.0.1:${port}/`),
  await probe("backend /proxy/<slug>", `${api}/proxy/${slug}`),
  await probe("next /p/<slug> (no cookie)", `${app}/p/${slug}`),
  await probe("next /p/<slug> (launch cookie)", `${app}/p/${slug}`, {
    headers: { cookie },
  }),
  await probe("next /p/<slug>/ (launch cookie)", `${app}/p/${slug}/`, {
    headers: { cookie },
  }),
];
for (const d of docs) print(d);

const launched = docs.find((d) => d.label.includes("launch cookie)") && d.status === 200);
const container = docs.find((d) => d.label.startsWith("container"));
const backend = docs.find((d) => d.label.startsWith("backend"));

console.log("\n--- 2) HTML asset URLs ---");
if (container?.body) {
  console.log("container HTML assets:");
  for (const a of extractAssets(container.body)) console.log(`  ${a}`);
  console.log(
    `  absolute-/assets: ${/["']\/assets\//.test(container.body)}`,
  );
  console.log(`  has <base>: ${/<base\s/i.test(container.body)}`);
}
if (launched?.body) {
  console.log("launched /p HTML assets:");
  for (const a of extractAssets(launched.body)) console.log(`  ${a}`);
  console.log(`  has <base>: ${/<base\s/i.test(launched.body)}`);
  console.log(
    `  history fence injected: ${launched.body.includes("history.pushState=function")}`,
  );
  console.log(
    `  HTML modified vs container: ${launched.body !== container?.body}`,
  );
}

console.log("\n--- 3) Asset HTTP probes ---");
const assetPaths = extractAssets(container?.body ?? "");
const cssJs = assetPaths.filter((a) => /\.(css|js)(\?|$)/i.test(a));

for (const asset of cssJs) {
  const name = asset.split("/").pop();
  // Root-absolute as Vite emits
  if (asset.startsWith("/")) {
    print(
      await probe(`container ${asset}`, `http://127.0.0.1:${port}${asset}`),
    );
    print(await probe(`backend /proxy${asset}`, `${api}/proxy/${slug}${asset}`));
    print(
      await probe(`next /p/<slug>${asset}`, `${app}/p/${slug}${asset}`),
    );
    print(
      await probe(`next root ${asset} +cookie`, `${app}${asset}`, {
        headers: { cookie },
      }),
    );
    print(
      await probe(`next root ${asset} NO cookie`, `${app}${asset}`),
    );
  }
  console.log(`  (${name})`);
}

console.log("\n--- 4) Common path matrix ---");
const paths = [
  "/assets/does-not-exist.css",
  "/_next/static/chunks/webpack.js",
  "/favicon.ico",
  "/favicon.svg",
  "/images/logo.png",
  "/fonts/inter.woff2",
];
for (const p of paths) {
  print(await probe(`next /p/<slug>${p}`, `${app}/p/${slug}${p}`));
}

console.log("\n--- 5) Response header sample (launched CSS if any) ---");
const cssRef = cssJs.find((a) => a.endsWith(".css"));
if (cssRef) {
  const cssUrl = cssRef.startsWith("/p/")
    ? `${app}${cssRef}`
    : `${app}/p/${slug}${cssRef.startsWith("/") ? cssRef : `/${cssRef}`}`;
  const res = await fetch(cssUrl, { headers: { cookie } });
  console.log(`GET ${cssUrl}`);
  console.log(`  status ${res.status}`);
  for (const h of [
    "content-type",
    "content-encoding",
    "cache-control",
    "access-control-allow-origin",
    "x-middleware-rewrite",
  ]) {
    console.log(`  ${h}: ${res.headers.get(h)}`);
  }
  const text = await res.text();
  console.log(`  startsWith valid css?: ${/^(\/\*|@|\:root|\.|body|html|\*)/.test(text.trim())}`);
  console.log(`  first 80: ${text.slice(0, 80).replace(/\n/g, " ")}`);
}

console.log("\n--- 6) Root cause signals ---");
const rootAssetNoCookie = await probe(
  "signal",
  `${app}/assets/index-probe`,
);
const launchedHtmlIsSharePage =
  launched?.body?.includes("Shared with you") ||
  launched?.body?.includes("Open Application");
const launchedLooksLikeVite =
  launched?.body?.includes('id="app"') ||
  launched?.body?.includes('id="root"');

console.log(`launched document is Share Page?: ${Boolean(launchedHtmlIsSharePage)}`);
console.log(`launched document looks like app shell?: ${Boolean(launchedLooksLikeVite)}`);
console.log(
  `container uses absolute /assets ?: ${Boolean(container?.body && /["']\/assets\//.test(container.body))}`,
);
console.log(
  `proxy HTML rewriter active?: ${Boolean(launched?.body?.includes("<base href="))}`,
);

console.log("\nDone.\n");
