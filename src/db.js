
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const paths = {
  main: path.join(DATA_DIR, 'centralqa.db'),
  qa: path.join(DATA_DIR, 'qa_center_v2.sqlite3'),
  glpi: path.join(DATA_DIR, 'glpi_dashboard.db'),
  ia: path.join(DATA_DIR, 'ia_center.db')
};
const cache = {};
const configured = new WeakSet();

function configureConnection(connection) {
  if (!connection || configured.has(connection)) return connection;
  configured.add(connection);
  connection.configure('busyTimeout', 10000);
  return connection;
}

function open(name='main') {
  if (!cache[name]) {
    cache[name] = new sqlite3.Database(paths[name], err => {
      if (err) console.error('Erro abrindo banco', name, paths[name], err.message);
    });
    configureConnection(cache[name]);
    cache[name].serialize(() => {
      cache[name].run('PRAGMA foreign_keys = ON', () => {});
      cache[name].run('PRAGMA journal_mode = WAL', () => {});
      cache[name].run('PRAGMA synchronous = NORMAL', () => {});
    });
  }
  return cache[name];
}
function all(name, sql, params=[]) {
  return new Promise((resolve, reject) => open(name).all(sql, params, (err, rows) => err ? reject(err) : resolve(rows || [])));
}
function get(name, sql, params=[]) {
  return new Promise((resolve, reject) => open(name).get(sql, params, (err, row) => err ? reject(err) : resolve(row || null)));
}
function run(name, sql, params=[]) {
  return new Promise((resolve, reject) => open(name).run(sql, params, function(err){
    if (err) reject(err); else resolve({ lastID: this.lastID, changes: this.changes });
  }));
}
async function scalar(name, sql, params=[]) {
  const row = await get(name, sql, params);
  if (!row) return 0;
  return row[Object.keys(row)[0]] || 0;
}
async function tableExists(name, table) {
  const row = await get(name, "SELECT name FROM sqlite_master WHERE type='table' AND name=?", [table]);
  return !!row;
}
async function columns(name, table) {
  return all(name, `PRAGMA table_info(${JSON.stringify(table)})`);
}
function qid(id) { return '"' + String(id).replace(/"/g, '""') + '"'; }
async function insert(name, table, data) {
  const keys = Object.keys(data).filter(k => data[k] !== undefined);
  const sql = `INSERT INTO ${qid(table)} (${keys.map(qid).join(',')}) VALUES (${keys.map(()=>'?').join(',')})`;
  return run(name, sql, keys.map(k => data[k]));
}
async function updateById(name, table, id, data) {
  const keys = Object.keys(data).filter(k => k !== 'id' && data[k] !== undefined);
  if (!keys.length) return { changes: 0 };
  const sql = `UPDATE ${qid(table)} SET ${keys.map(k => `${qid(k)}=?`).join(', ')} WHERE id=?`;
  return run(name, sql, [...keys.map(k => data[k]), id]);
}

function connectionCall(connection, method, sql, params=[]) {
  return new Promise((resolve, reject) => {
    if (method === 'run') {
      connection.run(sql, params, function(err) {
        if (err) reject(err);
        else resolve({ lastID:this.lastID, changes:this.changes });
      });
      return;
    }
    connection[method](sql, params, (err, value) => {
      if (err) reject(err);
      else resolve(method === 'all' ? (value || []) : (value || null));
    });
  });
}

async function transaction(name='main', callback) {
  const connection = await new Promise((resolve, reject) => {
    const instance = new sqlite3.Database(paths[name], err => err ? reject(err) : resolve(instance));
  });
  configureConnection(connection);
  await connectionCall(connection, 'run', 'PRAGMA foreign_keys = ON');
  await connectionCall(connection, 'run', 'PRAGMA journal_mode = WAL');
  await connectionCall(connection, 'run', 'PRAGMA synchronous = NORMAL');
  const tx = {
    all:(sql, params=[]) => connectionCall(connection, 'all', sql, params),
    get:(sql, params=[]) => connectionCall(connection, 'get', sql, params),
    run:(sql, params=[]) => connectionCall(connection, 'run', sql, params),
    scalar:async (sql, params=[]) => {
      const row = await connectionCall(connection, 'get', sql, params);
      return row ? (row[Object.keys(row)[0]] || 0) : 0;
    },
    insert:(table, data) => {
      const keys = Object.keys(data).filter(k => data[k] !== undefined);
      const sql = `INSERT INTO ${qid(table)} (${keys.map(qid).join(',')}) VALUES (${keys.map(()=>'?').join(',')})`;
      return connectionCall(connection, 'run', sql, keys.map(k => data[k]));
    },
    updateById:(table, id, data) => {
      const keys = Object.keys(data).filter(k => k !== 'id' && data[k] !== undefined);
      if (!keys.length) return Promise.resolve({ changes:0 });
      const sql = `UPDATE ${qid(table)} SET ${keys.map(k => `${qid(k)}=?`).join(', ')} WHERE id=?`;
      return connectionCall(connection, 'run', sql, [...keys.map(k => data[k]), id]);
    }
  };
  try {
    await tx.run('BEGIN IMMEDIATE');
    const result = await callback(tx);
    await tx.run('COMMIT');
    return result;
  } catch (err) {
    await tx.run('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await new Promise(resolve => connection.close(() => resolve()));
  }
}

module.exports = { DATA_DIR, paths, open, all, get, run, scalar, tableExists, columns, insert, updateById, transaction, qid };
