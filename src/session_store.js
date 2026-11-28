const session = require('express-session');

class SQLiteSessionStore extends session.Store {
  constructor(db, options={}) {
    super();
    this.db = db;
    this.table = options.table || 'app_sessions';
    this.defaultTtl = Number(options.defaultTtl || 8 * 60 * 60 * 1000);
    this.ready = this.ensureTable();
    const cleanupEvery = Number(options.cleanupEvery || 15 * 60 * 1000);
    this.timer = setInterval(() => this.cleanup().catch(() => {}), cleanupEvery);
    if (this.timer.unref) this.timer.unref();
  }

  async ensureTable() {
    await this.db.run('main', `CREATE TABLE IF NOT EXISTS ${this.table} (
      sid TEXT PRIMARY KEY,
      sess TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    )`);
    await this.db.run('main', `CREATE INDEX IF NOT EXISTS idx_${this.table}_expires ON ${this.table}(expires_at)`);
  }

  expires(sessionValue) {
    const cookieExpires = sessionValue && sessionValue.cookie && sessionValue.cookie.expires;
    const parsed = cookieExpires ? new Date(cookieExpires).getTime() : 0;
    return Number.isFinite(parsed) && parsed > Date.now() ? parsed : Date.now() + this.defaultTtl;
  }

  get(sid, callback) {
    this.ready.then(async () => {
      const row = await this.db.get('main', `SELECT sess,expires_at FROM ${this.table} WHERE sid=?`, [sid]);
      if (!row || Number(row.expires_at) <= Date.now()) {
        if (row) await this.db.run('main', `DELETE FROM ${this.table} WHERE sid=?`, [sid]).catch(() => {});
        callback(null, null);
        return;
      }
      try {
        callback(null, JSON.parse(row.sess));
      } catch (err) {
        await this.db.run('main', `DELETE FROM ${this.table} WHERE sid=?`, [sid]).catch(() => {});
        callback(null, null);
      }
    }).catch(err => callback(err));
  }

  set(sid, value, callback=()=>{}) {
    this.ready.then(() => this.db.run('main', `INSERT INTO ${this.table}(sid,sess,expires_at,updated_at)
      VALUES(?,?,?,?)
      ON CONFLICT(sid) DO UPDATE SET sess=excluded.sess,expires_at=excluded.expires_at,updated_at=excluded.updated_at`, [
      sid, JSON.stringify(value || {}), this.expires(value), new Date().toISOString()
    ])).then(() => callback(null)).catch(err => callback(err));
  }

  destroy(sid, callback=()=>{}) {
    this.ready.then(() => this.db.run('main', `DELETE FROM ${this.table} WHERE sid=?`, [sid]))
      .then(() => callback(null)).catch(err => callback(err));
  }

  touch(sid, value, callback=()=>{}) {
    this.ready.then(() => this.db.run('main', `UPDATE ${this.table} SET expires_at=?,updated_at=? WHERE sid=?`, [
      this.expires(value), new Date().toISOString(), sid
    ])).then(() => callback(null)).catch(err => callback(err));
  }

  cleanup() {
    return this.ready.then(() => this.db.run('main', `DELETE FROM ${this.table} WHERE expires_at<=?`, [Date.now()]));
  }
}

module.exports = SQLiteSessionStore;
