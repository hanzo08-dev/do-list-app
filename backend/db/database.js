const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const env = require('../config/env');

let dbInstance = null;
let inTransaction = false;

function ensureDir(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function persistDatabase() {
  if (!dbInstance || inTransaction) return;
  ensureDir(env.dbPath);
  const binary = Buffer.from(dbInstance.export());
  const tempPath = `${env.dbPath}.tmp`;
  fs.writeFileSync(tempPath, binary);
  fs.renameSync(tempPath, env.dbPath);
}

async function initDatabase() {
  if (dbInstance) return dbInstance;

  const SQL = await initSqlJs();
  ensureDir(env.dbPath);

  if (fs.existsSync(env.dbPath)) {
    const fileBuffer = fs.readFileSync(env.dbPath);
    dbInstance = new SQL.Database(fileBuffer);
  } else {
    dbInstance = new SQL.Database();
  }

  const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  dbInstance.run(schemaSql);
  persistDatabase();
  return dbInstance;
}

function getDb() {
  if (!dbInstance) {
    throw new Error('Database has not been initialized. Call initDatabase() first.');
  }
  return dbInstance;
}

function queryAll(sql, params = []) {
  const db = getDb();
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params.map((p) => (p === undefined ? null : p)));
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    return rows;
  } finally {
    stmt.free();
  }
}

function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function run(sql, params = []) {
  const db = getDb();
  db.run('PRAGMA foreign_keys = ON;');
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params.map((p) => (p === undefined ? null : p)));
    stmt.step();
  } finally {
    stmt.free();
  }

  const rowIdRes = queryOne('SELECT last_insert_rowid() AS id');
  const changesRes = queryOne('SELECT changes() AS changes');
  persistDatabase();

  return {
    lastInsertRowid: rowIdRes ? rowIdRes.id : null,
    changes: changesRes ? changesRes.changes : 0
  };
}

function transaction(fn) {
  const db = getDb();
  db.run('BEGIN TRANSACTION;');
  inTransaction = true;
  try {
    const result = fn();
    db.run('COMMIT;');
    inTransaction = false;
    persistDatabase();
    return result;
  } catch (err) {
    inTransaction = false;
    try {
      db.run('ROLLBACK;');
    } catch (_) {
      // Ignore rollback error if no active transaction
    }
    throw err;
  }
}

module.exports = {
  initDatabase,
  queryAll,
  queryOne,
  run,
  transaction
};
