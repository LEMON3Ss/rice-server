const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { authMiddleware, adminOnly } = require('../middleware/auth');

const router = express.Router();

async function addLog(action, actor, details, category) {
  try {
    await db.query(
      'INSERT INTO logs (id, action, actor, details, category) VALUES (?,?,?,?,?)',
      [Date.now(), action, actor, details, category]
    );
  } catch (_) {}
}

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }
    const u = username.trim().toLowerCase();
    const [rows] = await db.query('SELECT * FROM users WHERE username = ?', [u]);
    if (!rows.length) {
      await addLog('LOGIN_FAIL', 'system', 'Failed login: ' + username, 'auth');
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    const user = rows[0];
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      await addLog('LOGIN_FAIL', 'system', 'Failed login: ' + username, 'auth');
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    const token = jwt.sign(
      { id: user.id, username: user.username, fullName: user.fullName, role: user.role },
      process.env.JWT_SECRET || 'fallback_secret',
      { expiresIn: '7d' }
    );
    await addLog('LOGIN', user.username, user.fullName + ' logged in', 'auth');
    res.json({ token, user: { username: user.username, fullName: user.fullName, role: user.role } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { username, password, confirmPassword, fullName } = req.body;
    const u = (username || '').trim().toLowerCase();
    const n = (fullName || '').trim();
    if (!u) return res.status(400).json({ error: 'Username is required' });
    if (!n) return res.status(400).json({ error: 'Full name is required' });
    if (!password || password.length < 4) return res.status(400).json({ error: 'Password must be at least 4 characters' });
    if (password !== confirmPassword) return res.status(400).json({ error: 'Passwords do not match' });
    if (u === 'admin') return res.status(400).json({ error: 'Username already taken' });
    const [existing] = await db.query('SELECT id FROM users WHERE username = ?', [u]);
    if (existing.length) return res.status(400).json({ error: 'Username already taken' });
    const hashed = await bcrypt.hash(password, 10);
    await db.query('INSERT INTO users (username, password, fullName, role) VALUES (?,?,?,?)', [u, hashed, n, 'user']);
    await addLog('REGISTER', 'system', 'New account: ' + n + ' (@' + u + ')', 'auth');
    res.json({ message: 'Account created successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/auth/users (admin only)
router.get('/users', authMiddleware, adminOnly, async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT id, username, fullName, role, createdAt FROM users WHERE role != "admin" ORDER BY createdAt DESC'
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/auth/users/:username (admin only)
router.delete('/users/:username', authMiddleware, adminOnly, async (req, res) => {
  try {
    await db.query('DELETE FROM users WHERE username = ? AND role != "admin"', [req.params.username]);
    await addLog('DELETE_USER', req.user.username, 'Deleted: @' + req.params.username, 'auth');
    res.json({ message: 'User deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/auth/profile
router.put('/profile', authMiddleware, async (req, res) => {
  try {
    const { username, fullName, password } = req.body;
    const userId = req.user.id;

    // Get old username before updating
    const [oldRows] = await db.query('SELECT username FROM users WHERE id=?', [userId]);
    const oldUsername = oldRows[0]?.username;

    if (password) {
      const hash = await bcrypt.hash(password, 10);
      await db.query('UPDATE users SET username=?, fullName=?, password=? WHERE id=?', [username, fullName, hash, userId]);
    } else {
      await db.query('UPDATE users SET username=?, fullName=? WHERE id=?', [username, fullName, userId]);
    }

    // Update username on all their orders so orders dont disappear
    if (oldUsername && oldUsername !== username) {
      await db.query('UPDATE orders SET username=? WHERE username=?', [username, oldUsername]);
    }

    const [rows] = await db.query('SELECT id, username, fullName, role FROM users WHERE id=?', [userId]);
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;