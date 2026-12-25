const httpError = (status, message, errors) =>
  Object.assign(new Error(message), { status, errors });

module.exports = { httpError };
