const express = require('express');
const db = require('../db');
const { authMiddleware, adminOnly } = require('../middleware/auth');

const router = express.Router();

function formatOrder(r) {
  return {
    ...r,
    pickupDateTime: r.pickupDateTime instanceof Date ? r.pickupDateTime.toISOString() : r.pickupDateTime,
    orderedAt:      r.orderedAt      instanceof Date ? r.orderedAt.toISOString()      : r.orderedAt,
  };
}

async function addLog(actor, action, details, category) {
  try {
    await db.query('INSERT INTO logs (id, action, actor, details, category) VALUES (?,?,?,?,?)',
      [Date.now(), action, actor, details, category]);
  } catch (_) {}
}

// GET /api/orders
router.get('/', authMiddleware, async (req, res) => {
  try {
    let rows;
    if (req.user.role === 'admin') {
      [rows] = await db.query('SELECT o.*, u.fullName FROM orders o LEFT JOIN users u ON o.username = u.username ORDER BY o.orderedAt DESC');
    } else {
      [rows] = await db.query('SELECT * FROM orders WHERE username = ? ORDER BY orderedAt DESC', [req.user.username]);
    }
    res.json(rows.map(formatOrder));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/orders
router.post('/', authMiddleware, async (req, res) => {
  try {
    const { id, itemName, itemPrice, customerName, quantity, pickupDateTime } = req.body;
    const username = req.user.username;
    const [product] = await db.query('SELECT * FROM products WHERE name = ?', [itemName]);
    if (!product.length) return res.status(404).json({ error: 'Product not found' });
    if (product[0].stock < quantity) return res.status(400).json({ error: 'Not enough stock' });
    await db.query('UPDATE products SET stock = stock - ? WHERE name = ?', [quantity, itemName]);
    await db.query(
      'INSERT INTO orders (id, username, customerName, itemName, itemPrice, quantity, pickupDateTime, status) VALUES (?,?,?,?,?,?,?,?)',
      [id, username, customerName, itemName, itemPrice, quantity, new Date(pickupDateTime), 'Pending']
    );
    await addLog(username, 'PLACE_ORDER', customerName + ' ordered ' + itemName + ' x' + quantity, 'order');
    const [rows] = await db.query('SELECT * FROM orders WHERE id = ?', [id]);
    res.json(formatOrder(rows[0]));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/orders/:id (edit order)
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const { customerName, quantity, pickupDateTime } = req.body;
    const [existing] = await db.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!existing.length) return res.status(404).json({ error: 'Order not found' });
    const order = existing[0];
    if (req.user.role !== 'admin' && order.username !== req.user.username)
      return res.status(403).json({ error: 'Not your order' });
    if (order.status !== 'Pending')
      return res.status(400).json({ error: 'Can only edit Pending orders' });
    const diff = order.quantity - quantity;
    if (diff !== 0) {
      await db.query('UPDATE products SET stock = stock + ? WHERE name = ?', [diff, order.itemName]);
    }
    await db.query(
      'UPDATE orders SET customerName=?, quantity=?, pickupDateTime=? WHERE id=?',
      [customerName, quantity, new Date(pickupDateTime), req.params.id]
    );
    const [rows] = await db.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    res.json(formatOrder(rows[0]));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/orders/:id/status (admin only)
router.patch('/:id/status', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { status } = req.body;
    const valid = ['Pending', 'Processing', 'Ready', 'Picked Up'];
    if (!valid.includes(status)) return res.status(400).json({ error: 'Invalid status' });
    const [existing] = await db.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!existing.length) return res.status(404).json({ error: 'Order not found' });
    const old = existing[0];
    await db.query('UPDATE orders SET status = ? WHERE id = ?', [status, req.params.id]);
    await addLog(req.user.username, 'STATUS_CHANGE', old.customerName + ' ' + old.itemName + ': ' + old.status + ' to ' + status, 'order');
    if (status === 'Picked Up') {
      const [count] = await db.query('SELECT COUNT(*) as c FROM orders WHERE itemName = ? AND status = "Picked Up"', [old.itemName]);
      if (count[0].c >= 5) {
        await db.query('UPDATE products SET tag="BESTSELLER", tagStyle="red" WHERE name = ?', [old.itemName]);
      }
    }
    const [rows] = await db.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    res.json(formatOrder(rows[0]));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/orders/:id
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const [existing] = await db.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!existing.length) return res.status(404).json({ error: 'Order not found' });
    const order = existing[0];
    if (req.user.role !== 'admin' && order.username !== req.user.username)
      return res.status(403).json({ error: 'Not your order' });
    await db.query('UPDATE products SET stock = stock + ? WHERE name = ?', [order.quantity, order.itemName]);
    await db.query('DELETE FROM orders WHERE id = ?', [req.params.id]);
    await addLog(req.user.username, 'CANCEL_ORDER', 'Cancelled: ' + order.customerName + ' ' + order.itemName, 'order');
    res.json({ message: 'Order cancelled' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
