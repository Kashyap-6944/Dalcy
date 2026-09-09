/**
 * Live fixture: Flask redirect/form flow under /p/<slug>.
 *
 * Builds a minimal Flask app, uploads via Publy, and verifies:
 *   POST /p/<slug>/login → 302 Location: /p/<slug>/dashboard
 *   query-string redirects stay prefixed
 *   HTML form actions are rewritten
 *
 * Run: npm run test:proxy-redirect-deploy
 * Requires: Docker, Publy API on :4000, frontend on :3000
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const apiUrl = (process.env.PUBLY_API_URL ?? "http://localhost:4000").replace(
  /\/$/,
  "",
);
const appBase = (
  process.env.PUBLIC_APP_BASE_URL ?? "http://localhost:3000"
).replace(/\/$/, "");

async function writeFixture(root: string) {
  await fs.writeFile(
    path.join(root, "requirements.txt"),
    "Flask==3.1.0\n",
  );
  await fs.writeFile(
    path.join(root, "app.py"),
    `from flask import Flask, redirect, request, make_response

app = Flask(__name__)

@app.get("/")
def home():
    return """<!doctype html>
<html><head><title>Redirect Fixture</title></head>
<body>
  <h1>Home</h1>
  <a href="/dashboard">Dashboard link</a>
  <form method="POST" action="/login">
    <input name="user" value="demo"/>
    <button type="submit">Login</button>
  </form>
  <a href="/go-login">Go login redirect</a>
</body></html>"""

@app.get("/login")
def login_get():
    role = request.args.get("role", "")
    return f"<h1>Login</h1><p>role={role}</p>", 200

@app.post("/login")
def login_post():
    return redirect("/dashboard")

@app.get("/go-login")
def go_login():
    return redirect("/login?role=student")

@app.get("/dashboard")
def dashboard():
    return "<h1>Dashboard OK</h1>", 200

@app.get("/api/health")
def api_health():
    return {"ok": True}

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
`,
  );
}

async function zipDir(dir: string, zipPath: string) {
  // Prefer system zip tools over adding archiver as a dependency.
  const { spawn } = await import("node:child_process");
  await new Promise<void>((resolve, reject) => {
    const isWin = process.platform === "win32";
    const child = isWin
      ? spawn(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            `Compress-Archive -Path (Join-Path '${dir.replace(/'/g, "''")}' '*') -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`,
          ],
          { stdio: "inherit" },
        )
      : spawn("zip", ["-r", zipPath, "."], { cwd: dir, stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`zip exited ${code}`));
    });
  });
}

async function uploadAndDeploy(zipPath: string) {
  const form = new FormData();
  const bytes = await fs.readFile(zipPath);
  form.append(
    "project",
    new Blob([bytes], { type: "application/zip" }),
    "redirect-fixture.zip",
  );
  form.append("name", "redirect-fixture");

  const upload = await fetch(`${apiUrl}/upload`, { method: "POST", body: form });
  const uploaded = (await upload.json()) as {
    deploymentId?: string;
    applicationName?: string;
    success?: boolean;
    analysis?: { framework?: string };
  };
  assert.equal(upload.status, 201, JSON.stringify(uploaded));
  assert.ok(uploaded.deploymentId);
  assert.equal(uploaded.analysis?.framework, "flask");

  const run = await fetch(`${apiUrl}/deploy/${uploaded.deploymentId}/run`, {
    method: "POST",
  });
  const result = (await run.json()) as {
    success?: boolean;
    error?: string;
    container?: { hostPort?: number };
  };
  assert.ok(result.success, result.error ?? JSON.stringify(result));
  return {
    deploymentId: uploaded.deploymentId!,
    slug: uploaded.applicationName ?? "redirect-fixture",
    hostPort: result.container?.hostPort,
  };
}

async function cleanup(deploymentId: string) {
  try {
    await fetch(`${apiUrl}/deploy/${deploymentId}`, { method: "DELETE" });
  } catch {
    // best-effort
  }
}

async function main() {
  const health = await fetch(`${apiUrl}/health`);
  assert.ok(health.ok, "Publy API must be running");

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "publy-redirect-"));
  const zipPath = path.join(tmp, "app.zip");
  let deploymentId: string | null = null;

  try {
    await writeFixture(tmp);
    await zipDir(tmp, zipPath);
    const deployed = await uploadAndDeploy(zipPath);
    deploymentId = deployed.deploymentId;
    const slug = deployed.slug;
    const cookie = `publy_launch_${slug}=1`;
    const publicRoot = `${appBase}/p/${slug}`;

    // HTML rewrite: form action + anchors
    const home = await fetch(`${publicRoot}/`, {
      headers: { cookie },
      redirect: "manual",
    });
    assert.equal(home.status, 200);
    const homeHtml = await home.text();
    assert.match(homeHtml, new RegExp(`action="/p/${slug}/login"`));
    assert.match(homeHtml, new RegExp(`href="/p/${slug}/dashboard"`));

    // Query-string redirect
    const goLogin = await fetch(`${publicRoot}/go-login`, {
      headers: { cookie },
      redirect: "manual",
    });
    assert.equal(goLogin.status, 302);
    assert.equal(
      goLogin.headers.get("location"),
      `/p/${slug}/login?role=student`,
      "Flask redirect Location must be prefixed",
    );

    // Follow to login with query preserved
    const loginPage = await fetch(`${publicRoot}/login?role=student`, {
      headers: { cookie },
      redirect: "manual",
    });
    assert.equal(loginPage.status, 200);
    assert.match(await loginPage.text(), /role=student/);

    // POST login → dashboard Location under /p/<slug>
    const post = await fetch(`${publicRoot}/login`, {
      method: "POST",
      headers: {
        cookie,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "user=demo",
      redirect: "manual",
    });
    assert.equal(post.status, 302);
    assert.equal(post.headers.get("location"), `/p/${slug}/dashboard`);

    const dash = await fetch(`${publicRoot}/dashboard`, {
      headers: { cookie },
      redirect: "manual",
    });
    assert.equal(dash.status, 200);
    assert.match(await dash.text(), /Dashboard OK/);

    // API under public path
    const api = await fetch(`${publicRoot}/api/health`, {
      headers: { cookie },
      redirect: "manual",
    });
    assert.equal(api.status, 200);
    assert.equal((await api.json()).ok, true);

    // Must not land on Next 404 for bare /login (Location was prefixed)
    assert.notEqual(post.headers.get("location"), "/dashboard");
    assert.notEqual(goLogin.headers.get("location"), "/login?role=student");

    console.log(
      `proxy-redirect-deploy: PASS (slug=${slug}, port=${deployed.hostPort})`,
    );
  } finally {
    if (deploymentId) await cleanup(deploymentId);
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
