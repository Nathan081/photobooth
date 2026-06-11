const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'photobooth.db');

let db;
let SQL;

async function initDB() {
  SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  createTables();
  insertDefaults();
  return db;
}

function saveDB() {
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

function createTables() {
  db.run(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      guest_name TEXT,
      frame_id INTEGER,
      layout_id INTEGER,
      filter TEXT DEFAULT 'none',
      final_image TEXT,
      gif_path TEXT,
      status TEXT DEFAULT 'pending',
      print_status TEXT DEFAULT 'pending',
      printed_at INTEGER,
      created_at INTEGER DEFAULT (strftime('%s','now')),
      expires_at INTEGER,
      event_id INTEGER DEFAULT 1
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS frames (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      filename TEXT NOT NULL,
      thumbnail TEXT,
      active INTEGER DEFAULT 1,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS layouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      photo_count INTEGER DEFAULT 1,
      config TEXT NOT NULL,
      thumbnail TEXT,
      active INTEGER DEFAULT 1,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      logo TEXT,
      background TEXT,
      welcome_text TEXT DEFAULT 'Touch to Begin',
      qr_expiration INTEGER DEFAULT 1440,
      cleanup_time INTEGER DEFAULT 10,
      default_layout INTEGER DEFAULT 1,
      default_frame INTEGER,
      active INTEGER DEFAULT 1,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS analytics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      session_id TEXT,
      event_id INTEGER DEFAULT 1,
      metadata TEXT,
      created_at INTEGER DEFAULT (strftime('%s','now'))
    )
  `);

  saveDB();
}

function insertDefaults() {
  const bcrypt = require('bcryptjs');

  // Default admin
  const adminCheck = db.exec("SELECT id FROM admins WHERE username='admin'");
  if (!adminCheck.length || !adminCheck[0].values.length) {
    const hash = bcrypt.hashSync('admin123', 10);
    db.run("INSERT INTO admins (username, password) VALUES (?, ?)", ['admin', hash]);
  }

  // Default event
  const eventCheck = db.exec("SELECT id FROM events WHERE id=1");
  if (!eventCheck.length || !eventCheck[0].values.length) {
    db.run(`INSERT INTO events (id, name, welcome_text) VALUES (1, 'Wedding Photobooth', 'Touch to Begin Your Story')`);
  }

  // Default layouts
  const layoutCheck = db.exec("SELECT id FROM layouts WHERE id=1");
  if (!layoutCheck.length || !layoutCheck[0].values.length) {
    const layouts = [
      {
        name: 'Single Classic',
        photo_count: 1,
        config: JSON.stringify({
          canvas: { width: 1200, height: 1800 },
          photos: [{ x: 60, y: 60, w: 1080, h: 1080, rotation: 0 }],
          textArea: { x: 60, y: 1160, w: 1080, h: 80, fontSize: 36, align: 'center' }
        })
      },
      {
        name: 'Duo Strip',
        photo_count: 2,
        config: JSON.stringify({
          canvas: { width: 1200, height: 1800 },
          photos: [
            { x: 60, y: 60, w: 1080, h: 820, rotation: 0 },
            { x: 60, y: 920, w: 1080, h: 820, rotation: 0 }
          ],
          textArea: { x: 60, y: 1760, w: 1080, h: 60, fontSize: 28, align: 'center' }
        })
      },
      {
        name: 'Triple Strip',
        photo_count: 3,
        config: JSON.stringify({
          canvas: { width: 1200, height: 1800 },
          photos: [
            { x: 60, y: 40, w: 1080, h: 520, rotation: 0 },
            { x: 60, y: 600, w: 1080, h: 520, rotation: 0 },
            { x: 60, y: 1160, w: 1080, h: 520, rotation: 0 }
          ],
          textArea: { x: 60, y: 1720, w: 1080, h: 60, fontSize: 26, align: 'center' }
        })
      },
      {
        name: 'Quad Grid',
        photo_count: 4,
        config: JSON.stringify({
          canvas: { width: 1200, height: 1200 },
          photos: [
            { x: 20, y: 20, w: 568, h: 568, rotation: 0 },
            { x: 612, y: 20, w: 568, h: 568, rotation: 0 },
            { x: 20, y: 612, w: 568, h: 568, rotation: 0 },
            { x: 612, y: 612, w: 568, h: 568, rotation: 0 }
          ],
          textArea: null
        })
      }
    ];

    for (const l of layouts) {
      db.run("INSERT OR IGNORE INTO layouts (name, photo_count, config) VALUES (?, ?, ?)",
        [l.name, l.photo_count, l.config]);
    }
  }

  saveDB();
}

function query(sql, params = []) {
  try {
    const stmt = db.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  } catch (e) {
    console.error('Query error:', e.message, sql);
    return [];
  }
}

function run(sql, params = []) {
  try {
    db.run(sql, params);
    saveDB();
    return { changes: 1 };
  } catch (e) {
    console.error('Run error:', e.message);
    throw e;
  }
}

function get(sql, params = []) {
  const rows = query(sql, params);
  return rows[0] || null;
}

module.exports = { initDB, query, run, get, saveDB };
