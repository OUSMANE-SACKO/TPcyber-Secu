const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Busboy = require('busboy');
const sqlite3 = require('sqlite3').verbose();

const PORT = 3000;
const dbPath = path.join(__dirname, 'app.db');
const uploadsDir = path.join(__dirname, 'uploads');

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const db = new sqlite3.Database(dbPath);

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE,
      password TEXT
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT,
      original_name TEXT,
      stored_name TEXT,
      upload_date TEXT
    )
  `);

  db.run(
    "INSERT OR IGNORE INTO users(username, password) VALUES('admin', 'admin123')"
  );
});

const sessions = {};

function parseCookies(cookieHeader = '') {
  const cookies = {};
  cookieHeader.split(';').forEach((part) => {
    const [k, ...v] = part.trim().split('=');
    if (!k) return;
    cookies[k] = decodeURIComponent(v.join('='));
  });
  return cookies;
}

function createSession(username) {
  const sid = `${username}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  sessions[sid] = { username, createdAt: Date.now() };
  return sid;
}

function getCurrentUser(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const sid = cookies.sid;
  if (!sid || !sessions[sid]) return null;
  return sessions[sid].username;
}

function sendHtml(res, html, statusCode = 200) {
  res.writeHead(statusCode, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location });
  res.end();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function escapeHtml(str = '') {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function layout(title, content, user = null) {
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <header>
    <h1>TP Cyber - Web App Vulnérable</h1>
    <nav>
      <a href="/">Accueil</a>
      <a href="/register">Inscription</a>
      <a href="/login">Connexion</a>
      <a href="/dashboard">Dashboard</a>
      <a href="/logout">Déconnexion</a>
    </nav>
    <p>${user ? `Connecté en tant que <b>${escapeHtml(user)}</b>` : 'Non connecté'}</p>
  </header>
  <main>${content}</main>
</body>
</html>`;
}

function serveStatic(req, res, pathname) {
  const staticMap = {
    '/styles.css': { file: path.join(__dirname, 'public', 'styles.css'), type: 'text/css' }
  };

  if (!staticMap[pathname]) return false;

  fs.readFile(staticMap[pathname].file, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': staticMap[pathname].type });
    res.end(data);
  });

  return true;
}

async function handleRegister(req, res) {
  if (req.method === 'GET') {
    const html = layout(
      'Inscription',
      `
      <h2>Inscription</h2>
      <form method="POST" action="/register">
        <label>Nom d'utilisateur: <input name="username" required /></label><br/>
        <label>Mot de passe: <input type="password" name="password" required /></label><br/>
        <button type="submit">Créer un compte</button>
      </form>
      <p class="warning">Vulnérabilité volontaire: mot de passe stocké en clair dans la base.</p>
      `,
      getCurrentUser(req)
    );
    sendHtml(res, html);
    return;
  }

  if (req.method === 'POST') {
    const body = await readBody(req);
    const params = new URLSearchParams(body);
    const username = params.get('username') || '';
    const password = params.get('password') || '';

    db.run(
      'INSERT INTO users(username, password) VALUES(?, ?)',
      [username, password],
      function onInsert(err) {
        if (err) {
          sendHtml(
            res,
            layout('Erreur', `<p>Erreur inscription: ${escapeHtml(err.message)}</p><a href="/register">Retour</a>`),
            400
          );
          return;
        }
        redirect(res, '/login');
      }
    );
  }
}

async function handleLogin(req, res) {
  if (req.method === 'GET') {
    const html = layout(
      'Connexion',
      `
      <h2>Connexion</h2>
      <form method="POST" action="/login">
        <label>Nom d'utilisateur: <input name="username" required /></label><br/>
        <label>Mot de passe: <input type="password" name="password" required /></label><br/>
        <button type="submit">Se connecter</button>
      </form>
      <p class="warning">Vulnérabilité volontaire: requête SQL construite par concaténation.</p>
      <p>Exemple test SQLi: <code>' OR '1'='1</code></p>
      `,
      getCurrentUser(req)
    );
    sendHtml(res, html);
    return;
  }

  if (req.method === 'POST') {
    const body = await readBody(req);
    const params = new URLSearchParams(body);
    const username = params.get('username') || '';
    const password = params.get('password') || '';

    // Vulnérable exprès: injection SQL possible.
    const query = `SELECT * FROM users WHERE username = '${username}' AND password = '${password}'`;

    db.get(query, (err, row) => {
      if (err) {
        sendHtml(res, layout('Erreur SQL', `<p>${escapeHtml(err.message)}</p>`), 500);
        return;
      }

      if (!row) {
        sendHtml(
          res,
          layout('Connexion refusée', '<p>Identifiants invalides.</p><a href="/login">Réessayer</a>'),
          401
        );
        return;
      }

      const sid = createSession(row.username);
      res.writeHead(302, {
        Location: '/dashboard',
        'Set-Cookie': `sid=${encodeURIComponent(sid)}; HttpOnly`
      });
      res.end();
    });
  }
}

function handleLogout(res) {
  res.writeHead(302, {
    Location: '/',
    'Set-Cookie': 'sid=; Max-Age=0'
  });
  res.end();
}

function renderHome(req, res) {
  const user = getCurrentUser(req);
  sendHtml(
    res,
    layout(
      'Accueil',
      `
      <section>
        <h2>Bienvenue</h2>
        <p>Cette application est volontairement vulnérable pour un TP pédagogique.</p>
        <ul>
          <li>Injection SQL sur la connexion et la recherche utilisateur</li>
          <li>Mots de passe stockés en clair</li>
          <li>Upload de fichiers sans validation forte</li>
          <li>Téléchargement avec contrôle d'accès insuffisant (IDOR/path traversal)</li>
        </ul>
      </section>
      `,
      user
    )
  );
}

function renderDashboard(req, res) {
  const user = getCurrentUser(req);
  if (!user) {
    redirect(res, '/login');
    return;
  }

  // Vulnérable exprès: recherche SQL injectable depuis q.
  const url = new URL(req.url, `http://${req.headers.host}`);
  const q = url.searchParams.get('q') || '';
  const searchQuery = `SELECT id, username, password FROM users WHERE username LIKE '%${q}%'`;

  db.all(searchQuery, (searchErr, usersRows = []) => {
    if (searchErr) {
      sendHtml(res, layout('Erreur SQL', `<p>${escapeHtml(searchErr.message)}</p>`, user), 500);
      return;
    }

    db.all(
      `SELECT id, username, original_name, stored_name, upload_date FROM files ORDER BY id DESC`,
      (filesErr, filesRows = []) => {
        if (filesErr) {
          sendHtml(res, layout('Erreur', `<p>${escapeHtml(filesErr.message)}</p>`, user), 500);
          return;
        }

        const usersList = usersRows
          .map((u) => `<li>#${u.id} - ${escapeHtml(u.username)} (mdp: ${escapeHtml(u.password)})</li>`)
          .join('');

        const filesList = filesRows
          .map(
            (f) =>
              `<li>#${f.id} ${escapeHtml(f.original_name)} (owner: ${escapeHtml(
                f.username
              )}) - <a href="/download?file=${encodeURIComponent(f.stored_name)}">Télécharger</a></li>`
          )
          .join('');

        const html = layout(
          'Dashboard',
          `
          <h2>Dashboard</h2>
          <p class="warning">Zone volontairement vulnérable, à utiliser uniquement en environnement de test.</p>

          <h3>Upload de fichier</h3>
          <form method="POST" action="/upload" enctype="multipart/form-data">
            <input type="file" name="cv" required />
            <button type="submit">Envoyer</button>
          </form>
          <p class="warning">Vulnérabilité volontaire: nom de fichier non assaini.</p>

          <h3>Téléchargement de fichier</h3>
          <p>Vulnérabilité volontaire: aucun contrôle d'autorisation par propriétaire.</p>
          <ul>${filesList || '<li>Aucun fichier</li>'}</ul>

          <h3>Recherche utilisateurs (SQL injectable)</h3>
          <form method="GET" action="/dashboard">
            <input name="q" value="${escapeHtml(q)}" placeholder="Recherche username" />
            <button type="submit">Rechercher</button>
          </form>
          <ul>${usersList || '<li>Aucun résultat</li>'}</ul>
          `,
          user
        );

        sendHtml(res, html);
      }
    );
  });
}

function handleUpload(req, res) {
  const user = getCurrentUser(req);
  if (!user) {
    redirect(res, '/login');
    return;
  }

  const busboy = Busboy({ headers: req.headers });
  let uploaded = false;

  busboy.on('file', (fieldname, file, info) => {
    const { filename } = info;

    // Vulnérable exprès: filename non assaini -> potentielle traversal.
    const storedName = `${Date.now()}-${filename}`;
    const saveTo = path.join(uploadsDir, storedName);
    const stream = fs.createWriteStream(saveTo);

    file.pipe(stream);

    stream.on('close', () => {
      uploaded = true;
      db.run(
        'INSERT INTO files(username, original_name, stored_name, upload_date) VALUES(?, ?, ?, ?)',
        [user, filename, storedName, new Date().toISOString()]
      );
    });
  });

  busboy.on('finish', () => {
    if (!uploaded) {
      sendHtml(res, layout('Upload', '<p>Aucun fichier reçu.</p><a href="/dashboard">Retour</a>', user), 400);
      return;
    }
    redirect(res, '/dashboard');
  });

  req.pipe(busboy);
}

function handleDownload(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const file = url.searchParams.get('file') || '';

  // Vulnérable exprès: pas de contrôle owner + path join direct.
  const targetPath = path.join(uploadsDir, file);

  fs.readFile(targetPath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Fichier introuvable');
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${path.basename(file)}"`
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathname = url.pathname;

    if (serveStatic(req, res, pathname)) return;

    if (pathname === '/' && req.method === 'GET') return renderHome(req, res);
    if (pathname === '/register') return handleRegister(req, res);
    if (pathname === '/login') return handleLogin(req, res);
    if (pathname === '/logout' && req.method === 'GET') return handleLogout(res);
    if (pathname === '/dashboard' && req.method === 'GET') return renderDashboard(req, res);
    if (pathname === '/upload' && req.method === 'POST') return handleUpload(req, res);
    if (pathname === '/download' && req.method === 'GET') return handleDownload(req, res);

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Erreur serveur: ${err.message}`);
  }
});

server.listen(PORT, () => {
  console.log(`Serveur démarré sur http://localhost:${PORT}`);
  console.log('Compte de démonstration: admin / admin123');
});
