class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

function invalidArgument(message) {
  return new ApiError("INVALID_ARGUMENT", message, 400);
}

function customerNotFound() {
  return new ApiError(
    "CUSTOMER_NOT_FOUND",
    "customer not found in current org",
    404
  );
}

function auditLogNotFound() {
  return new ApiError("AUDIT_LOG_NOT_FOUND", "audit log not found", 404);
}

function embeddingDimensionMismatch(expected) {
  return new ApiError(
    "EMBEDDING_DIMENSION_MISMATCH",
    `embedding dimension must be ${expected}`,
    400
  );
}

function internalError() {
  return new ApiError("INTERNAL_ERROR", "internal server error", 500);
}

function toErrorResponse(error) {
  const apiError = error instanceof ApiError ? error : internalError();
  return {
    status: apiError.status,
    body: {
      error: {
        code: apiError.code,
        message: apiError.message,
      },
    },
  };
}

module.exports = {
  ApiError,
  invalidArgument,
  customerNotFound,
  auditLogNotFound,
  embeddingDimensionMismatch,
  toErrorResponse,
};
