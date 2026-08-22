const express = require("express");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

const deployments = new Map();

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "publy-api" });
});

app.post("/api/analyze", (req, res) => {
  const { folderName } = req.body || {};
  const id = `dep_${Date.now().toString(36)}`;

  deployments.set(id, {
    id,
    folderName: folderName || "runlet",
    framework: "Next.js",
    status: "analyzing",
    createdAt: new Date().toISOString(),
  });

  res.json({
    id,
    framework: "Next.js",
    runtime: "Node 20",
    dependencies: 48,
    estimatedSeconds: 8,
  });
});

app.post("/api/publish", (req, res) => {
  const { id } = req.body || {};
  const deployment = deployments.get(id) || {
    id: id || `dep_${Date.now().toString(36)}`,
    folderName: "runlet",
  };

  deployment.status = "publishing";
  deployment.url = "https://runlet.publy.app";
  deployments.set(deployment.id, deployment);

  res.json({
    id: deployment.id,
    url: deployment.url,
    status: "publishing",
    steps: [
      "Provision Runtime",
      "Configure Networking",
      "Generate Secure URL",
      "Launch Application",
    ],
  });
});

app.get("/api/status/:id", (req, res) => {
  const deployment = deployments.get(req.params.id);
  if (!deployment) {
    return res.status(404).json({ error: "Deployment not found" });
  }
  res.json(deployment);
});

app.listen(PORT, () => {
  console.log(`Publy API running on http://localhost:${PORT}`);
});
