const config = {
  port: Number(process.env.PORT || 3000),
  databaseUrl:
    process.env.DATABASE_URL ||
    "postgresql://app_user:app_password@localhost:5432/customer_context",
  embeddingDimension: Number(process.env.EMBEDDING_DIMENSION || 1536),
  defaultMatchCount: Number(process.env.DEFAULT_MATCH_COUNT || 8),
  maxMatchCount: Number(process.env.MAX_MATCH_COUNT || 20),
};

module.exports = { config };
