const os = require("node:os");
const path = require("node:path");

const config = {
  port: Number(process.env.PORT || 3000),
  databaseUrl:
    process.env.DATABASE_URL ||
    "postgresql://app_user:app_password@localhost:5432/customer_context",
  embeddingDimension: Number(process.env.EMBEDDING_DIMENSION || 1536),
  defaultMatchCount: Number(process.env.DEFAULT_MATCH_COUNT || 8),
  maxMatchCount: Number(process.env.MAX_MATCH_COUNT || 20),
  openclawSessionLogsDir:
    process.env.OPENCLAW_SESSION_LOGS_DIR ||
    path.join(os.homedir(), ".openclaw/agents/xiaoyuzhou/sessions"),
};

module.exports = { config };
