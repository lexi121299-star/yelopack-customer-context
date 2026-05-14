const { config } = require("./config");
const { pool } = require("./db");
const { createApp } = require("./http/app");

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`customer context api listening on :${config.port}`);
});

async function shutdown(signal) {
  console.log(`received ${signal}, shutting down`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
