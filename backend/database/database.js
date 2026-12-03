const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Database = require('better-sqlite3');

const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'database.sqlite');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
const addColumn = (table, name, type) => {
  const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name));
  if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
};
addColumn('account', 'client_name', "TEXT NOT NULL DEFAULT 'R.K. Sharma'");
addColumn('account', 'client_id', "TEXT NOT NULL DEFAULT 'SIM56797811'");
for (const [name, type] of [['ltp_min', 'REAL'], ['ltp_max', 'REAL'], ['pnl_mode', "TEXT NOT NULL DEFAULT 'AUTO'"], ['manual_pnl_pct', 'REAL'], ['pnl_min_pct', 'REAL'], ['pnl_max_pct', 'REAL'], ['quantity_mode', "TEXT NOT NULL DEFAULT 'LOTS'"], ['change_pct_mode', "TEXT NOT NULL DEFAULT 'AUTO'"], ['manual_change_pct', 'REAL'], ['change_min_pct', 'REAL'], ['change_max_pct', 'REAL']]) addColumn('positions', name, type);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, device_hash TEXT, locked INTEGER NOT NULL DEFAULT 0 CHECK(locked IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, locked_at TEXT);
  CREATE TABLE IF NOT EXISTS sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, token_hash TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, device_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
  CREATE TABLE IF NOT EXISTS client_charges (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, brokerage REAL NOT NULL DEFAULT 0, exchange_charges REAL NOT NULL DEFAULT 0, taxes REAL NOT NULL DEFAULT 0, other_charges REAL NOT NULL DEFAULT 0);
`);
const hashPassword = password => crypto.scryptSync(String(password), process.env.AUTH_PASSWORD_SALT || 'trading-simulator-password-salt', 32).toString('hex');
// Keep the two demo credentials usable after a Vercel cold start, even if an older
// SQLite file was deployed with a different password salt.
const seedUser = db.prepare(`INSERT INTO users(username,password_hash,device_hash,locked,locked_at) VALUES(?,?,NULL,0,NULL)
  ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash,device_hash=NULL,locked=0,locked_at=NULL`);
for (const [username, password] of [['client1', process.env.CLIENT1_PASSWORD || 'Client1@12345'], ['client2', process.env.CLIENT2_PASSWORD || 'Client2@12345']]) seedUser.run(username, hashPassword(password));
const accountSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='account'").get()?.sql || '';
if (/CHECK\s*\(\s*id\s*=\s*1\s*\)/i.test(accountSql)) {
  db.exec(`CREATE TABLE account_migrated (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL UNIQUE, trading_balance REAL NOT NULL DEFAULT 100000, available_balance REAL NOT NULL DEFAULT 100000, client_name TEXT NOT NULL DEFAULT 'R.K. Sharma', client_id TEXT NOT NULL DEFAULT 'SIM56797811', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); INSERT INTO account_migrated SELECT id,user_id,trading_balance,available_balance,client_name,client_id,updated_at FROM account; DROP TABLE account; ALTER TABLE account_migrated RENAME TO account;`);
}
db.prepare('INSERT OR IGNORE INTO account(id, user_id, trading_balance, available_balance) VALUES(1, ?, ?, ?)').run('client1', 100000, 100000);
if (!db.prepare('SELECT id FROM account WHERE user_id=?').get('client2')) db.prepare('INSERT INTO account(id,user_id,trading_balance,available_balance,client_name,client_id) VALUES(?,?,?,?,?,?)').run(2, 'client2', 100000, 100000, 'Client 2', 'CLIENT2');
for (const table of ['positions', 'orders', 'watchlists', 'transactions', 'fund_transactions']) addColumn(table, 'user_id', 'INTEGER NOT NULL DEFAULT 1');
const legacyCharges = db.prepare('SELECT brokerage,exchange_charges,taxes,other_charges FROM charges WHERE id=1').get() || { brokerage: 0, exchange_charges: 0, taxes: 0, other_charges: 0 };
const chargeInsert = db.prepare('INSERT OR IGNORE INTO client_charges(user_id,brokerage,exchange_charges,taxes,other_charges) VALUES(?,?,?,?,?)');
for (const user of db.prepare('SELECT id FROM users ORDER BY id').all()) chargeInsert.run(user.id, ...(user.id === 1 ? [legacyCharges.brokerage, legacyCharges.exchange_charges, legacyCharges.taxes, legacyCharges.other_charges] : [0, 0, 0, 0]));
const legacySampleIds = db.prepare("SELECT DISTINCT reference_id FROM transactions WHERE type='TRADE' AND description LIKE 'Sample % position · simulated' AND reference_id IS NOT NULL").all().map(row => Number(row.reference_id)).filter(Number.isInteger);
if (legacySampleIds.length) { const placeholders = legacySampleIds.map(() => '?').join(','); db.transaction(() => { db.prepare(`DELETE FROM orders WHERE position_id IN (${placeholders}) AND user_id=1`).run(...legacySampleIds); db.prepare(`DELETE FROM transactions WHERE reference_id IN (${placeholders}) AND user_id=1`).run(...legacySampleIds); db.prepare(`DELETE FROM positions WHERE id IN (${placeholders}) AND user_id=1`).run(...legacySampleIds); })(); }
const markets = [['NIFTY 50','NIFTY 50',23481.75,1.94,'Indices'], ['BANKEX','BANKEX',60550.51,2.21,'Indices'], ['GOLD','Gold',71925,0.58,'Commodities'], ['SILVER','Silver',86420,-0.24,'Commodities'], ['RELIANCE','Reliance Industries',2975,0.85,'Stocks'], ['TCS','Tata Consultancy Services',3450,0.88,'Stocks'], ['MIDCAPNIFTY','NIFTY Midcap Select',12786.30,0.42,'F&O'], ['VOLTAS','Voltas',0.05,-0.12,'Stocks'], ['INFY','Infosys',1548.25,0.31,'Stocks'], ['HDFCBANK','HDFC Bank',1725.60,-0.18,'Stocks'], ['ICICIBANK','ICICI Bank',1257.40,0.66,'Stocks'], ['TATAMOTORS','Tata Motors',978.15,1.12,'Stocks']];
const marketInsert = db.prepare('INSERT OR IGNORE INTO market_data(symbol,label,price,change_percent,category,simulated) VALUES(?,?,?,?,?,1)');
db.transaction(() => markets.forEach(row => marketInsert.run(...row)))();
module.exports = db;
module.exports.hashPassword = hashPassword;
module.exports.hashToken = value => crypto.createHash('sha256').update(String(value)).digest('hex');
