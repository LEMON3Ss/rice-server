const express = require('express');
const db = require('../db');
const { authMiddleware, adminOnly } = require('../middleware/auth');

const router = express.Router();

async function addLog(actor, action, details, category) {
  try {
    await db.query('INSERT INTO logs (id, action, actor, details, category) VALUES (?,?,?,?,?)',
      [Date.now(), action, actor, details, category]);
  } catch (_) {}
}

// GET /api/products
router.get('/', authMiddleware, async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM products ORDER BY createdAt DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/products (admin only)
router.post('/', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { name, kilo, price, tag, tagStyle, img, stock } = req.body;
    if (!name) return res.status(400).json({ error: 'Name is required' });
    const [result] = await db.query(
      'INSERT INTO products (name, kilo, price, tag, tagStyle, img, stock) VALUES (?,?,?,?,?,?,?)',
      [name, kilo, price, tag || 'NEW', tagStyle || 'green', img || '', stock || 0]
    );
    await addLog(req.user.username, 'ADD_PRODUCT', 'Added: ' + name + ' stock:' + stock, 'product');
    const [rows] = await db.query('SELECT * FROM products WHERE id = ?', [result.insertId]);
    res.json(rows[0]);
  } catch (err) {
    console.error('Add product error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/products/:id (admin only)
router.put('/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { name, kilo, price, tag, tagStyle, img, stock } = req.body;
    await db.query(
      'UPDATE products SET name=?, kilo=?, price=?, tag=?, tagStyle=?, img=?, stock=? WHERE id=?',
      [name, kilo, price, tag, tagStyle, img, stock, req.params.id]
    );
    await addLog(req.user.username, 'EDIT_PRODUCT', 'Updated: ' + name, 'product');
    const [rows] = await db.query('SELECT * FROM products WHERE id = ?', [req.params.id]);
    res.json(rows[0]);
  } catch (err) {
    console.error('Edit product error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/products/:id/stock (admin only)
router.patch('/:id/stock', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { amount } = req.body;
    await db.query('UPDATE products SET stock = stock + ? WHERE id = ?', [amount, req.params.id]);
    const [rows] = await db.query('SELECT * FROM products WHERE id = ?', [req.params.id]);
    await addLog(req.user.username, 'ADD_STOCK', 'Restocked ' + rows[0].name + ' +' + amount, 'stock');
    res.json(rows[0]);
  } catch (err) {
    console.error('Stock error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/products/:id (admin only)
router.delete('/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const [rows] = await db.query('SELECT name FROM products WHERE id = ?', [req.params.id]);
    await db.query('DELETE FROM products WHERE id = ?', [req.params.id]);
    if (rows.length) await addLog(req.user.username, 'DELETE_PRODUCT', 'Deleted: ' + rows[0].name, 'product');
    res.json({ message: 'Product deleted' });
  } catch (err) {
    console.error('Delete product error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;