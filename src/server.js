'use strict';

const config = require('./config');
const { createApp } = require('./app');

const app = createApp();
const server = app.listen(config.port, () => {
  app.locals.ctx.logger.info('server_started', { port: config.port, dbFile: config.dbFile });
  console.log(`WardRx running at http://localhost:${config.port}`);
});

function shutdown() {
  server.close(() => {
    app.locals.ctx.db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = server;
