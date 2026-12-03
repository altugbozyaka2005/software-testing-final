'use strict';

/** `npm run seed` - deletes the local database file and re-creates it with seed data. */

const fs = require('node:fs');
const config = require('../config');
const { openDatabase } = require('./database');
const { createRepositories } = require('./repositories');
const { seed } = require('./seed');

if (config.dbFile !== ':memory:' && fs.existsSync(config.dbFile)) fs.unlinkSync(config.dbFile);
const db = openDatabase(config.dbFile);
seed(createRepositories(db));
db.close();
console.log(`Database ${config.dbFile} reset with seed data.`);
