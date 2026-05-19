const path = require("node:path");
const express = require("express");
const { config } = require("../config");
const { pool } = require("../db");
const { AuditLogService } = require("../services/auditLogService");
const { CustomerService } = require("../services/customerService");
const { SessionReviewService } = require("../services/sessionReviewService");
const { SessionLogService } = require("../services/sessionLogService");
const { ApiError, invalidArgument, toErrorResponse } = require("../errors");

function asyncHandler(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

function createApp(options = {}) {
  const service =
    options.service ||
    new CustomerService(pool, {
      embeddingDimension: config.embeddingDimension,
      defaultMatchCount: config.defaultMatchCount,
      maxMatchCount: config.maxMatchCount,
    });
  const auditLogService =
    options.auditLogService || new AuditLogService(pool);
  const sessionLogService =
    options.sessionLogService ||
    new SessionLogService({
      sessionsDir: config.openclawSessionLogsDir,
    });
  const sessionReviewService =
    options.sessionReviewService || new SessionReviewService(pool);
  const publicDir = path.join(__dirname, "../../public");
  const auditDashboardPath = path.join(publicDir, "audit.html");

  const app = express();

  app.use(express.json({ limit: "1mb" }));

  app.get(
    "/health",
    asyncHandler(async (_request, response) => {
      await service.healthCheck();
      response.json({ status: "ok" });
    })
  );

  app.post(
    "/customers",
    asyncHandler(async (request, response) => {
      const customer = await service.createCustomer(request.body);
      response.status(201).json({ customer });
    })
  );

  app.get(
    "/customers/:customerId",
    asyncHandler(async (request, response) => {
      const customer = await service.getCustomer({
        org_id: request.query.org_id,
        customer_id: request.params.customerId,
      });
      response.json({ customer });
    })
  );

  app.post(
    "/customer-memories",
    asyncHandler(async (request, response) => {
      const memory = await service.appendCustomerMemory(request.body);
      response.status(201).json({ memory });
    })
  );

  app.post(
    "/customer-memories/search",
    asyncHandler(async (request, response) => {
      const items = await service.searchCustomerMemories(request.body);
      response.json({ items });
    })
  );

  app.post(
    "/agent/customer-context",
    asyncHandler(async (request, response) => {
      const result = await service.getAgentCustomerContext(request.body);
      response.json(result);
    })
  );

  app.get(
    "/api/audit-logs",
    asyncHandler(async (request, response) => {
      const result = await auditLogService.listAuditLogs(request.query);
      response.json(result);
    })
  );

  app.get(
    "/api/audit-logs/:auditLogId",
    asyncHandler(async (request, response) => {
      const result = await auditLogService.getAuditLogDetail(
        request.params.auditLogId
      );
      response.json(result);
    })
  );

  app.get(
    "/api/session-logs",
    asyncHandler(async (request, response) => {
      const result = await sessionLogService.listSessionLogs(request.query);
      result.items = await sessionReviewService.attachReviewSummaries(result.items);
      response.json(result);
    })
  );

  app.get(
    "/api/session-log-reviews",
    asyncHandler(async (request, response) => {
      const result = await sessionReviewService.getReview(request.query);
      response.json(result);
    })
  );

  app.put(
    "/api/session-log-reviews",
    asyncHandler(async (request, response) => {
      const result = await sessionReviewService.upsertReview(request.body);
      response.json(result);
    })
  );

  app.use(express.static(publicDir));

  app.get(["/audit", "/audit/:auditLogId"], (_request, response) => {
    response.sendFile(auditDashboardPath);
  });

  app.use((_request, _response, next) => {
    next(new ApiError("INVALID_ARGUMENT", "route not found", 404));
  });

  app.use((error, _request, response, _next) => {
    const normalized =
      error && error.type === "entity.parse.failed"
        ? invalidArgument("invalid json body")
        : error;

    if (!(normalized instanceof ApiError)) {
      console.error(normalized);
    }

    const { status, body } = toErrorResponse(normalized);
    response.status(status).json(body);
  });

  return app;
}

module.exports = { createApp };
