'use strict';

/**
 * Worker script for the MCP runner tests: a call with `args.hang` never
 * returns (a busy loop, like a converter stuck on its input); every other call
 * goes to the real worker. The time limit test does not depend on an input
 * that happens to be slow in the installed marked version.
 */

const { parentPort } = require('node:worker_threads');

parentPort.on('message', (message) => {
  while (message?.args?.hang) {
    // Blocks this thread until the runner terminates the worker.
  }
});

require('../../server/src/utils/mcp-worker.js');
