// src/auditContext.js
//
// Holds the current request for the duration of that request's async work.
// auditMiddleware.js sets it; prismaClient.js reads it so every database
// change can be logged under the user who caused it.
// Outside a request (scripts, background jobs) there is no context and the
// actor is recorded as "system".

const { AsyncLocalStorage } = require('async_hooks');

const als = new AsyncLocalStorage();

function getContext() {
  return als.getStore();
}

module.exports = { als, getContext };
