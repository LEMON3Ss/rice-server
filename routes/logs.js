const express = require('express');
const db = require('../db');
const { authMiddleware, adminOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/logs (admin only)
router.get('/', authMiddleware, adminOnly, async (req, res) => {
  try {
    const limit = Number(req.query.limit) || 200;
    const category = req.query.category;
    let query = 'SELECT * FROM logs';
    const params = [];
    if (category && category !== 'all') {
      query += ' WHERE category = ?';
      params.push(category);
    }
    query += ' ORDER BY timestamp DESC LIMIT ?';
    params.push(limit);
    const [rows] = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/logs (admin only)
router.delete('/', authMiddleware, adminOnly, async (req, res) => {
  try {
    await db.query('DELETE FROM logs');
    res.json({ message: 'Logs cleared' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
