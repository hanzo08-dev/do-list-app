function errorHandler(err, req, res, next) {
  console.error('[API Error]', err);
  if (res.headersSent) {
    return next(err);
  }
  const status = err.status || 500;
  res.status(status).json({
    error: status === 500 ? 'An unexpected server error occurred. Please try again.' : err.message
  });
}

module.exports = { errorHandler };
