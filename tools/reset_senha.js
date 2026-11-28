// Troca a senha de um usuário direto no banco.
// Uso: node tools/reset_senha.js <usuario> <nova-senha>
const path = require('path');
const sqlite3 = require('sqlite3');
const { hashPassword } = require('../src/auth');

const [username, senha] = process.argv.slice(2);
if (!username || !senha) {
  console.log('Uso: node tools/reset_senha.js <usuario> <nova-senha>');
  process.exit(1);
}
if (senha.length < 10) {
  console.log('A senha precisa ter pelo menos 10 caracteres.');
  process.exit(1);
}

const db = new sqlite3.Database(path.join(__dirname, '..', 'data', 'centralqa.db'));
db.run(
  'UPDATE users SET password_hash=?, failed_login_count=0, locked_until=NULL, must_change_password=0, updated_at=CURRENT_TIMESTAMP WHERE lower(username)=lower(?)',
  [hashPassword(senha), username],
  function (err) {
    if (err) { console.error(err.message); process.exit(1); }
    if (!this.changes) { console.log(`Usuário "${username}" não encontrado.`); process.exit(1); }
    db.run('PRAGMA wal_checkpoint(TRUNCATE)', () => {
      console.log(`Senha de "${username}" trocada.`);
      db.close();
    });
  }
);
