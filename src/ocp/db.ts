import Database from 'better-sqlite3'
import type { Product } from './types.js'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sku TEXT UNIQUE NOT NULL,
  description TEXT,
  price REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  stock_quantity INTEGER NOT NULL DEFAULT 0,
  image_url TEXT,
  category TEXT
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deal_id TEXT UNIQUE NOT NULL,
  session_id TEXT NOT NULL,
  total REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'completed',
  shipping_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL
);
`

const SEED_PRODUCTS = [
  { name: 'Classic White T-Shirt', sku: 'TSHIRT-WHT-M', description: 'A comfortable classic white t-shirt, medium size', price: 29.99, currency: 'USD', stock_quantity: 50, category: 'clothing' },
  { name: 'Black Running Shoes', sku: 'SHOE-RUN-BLK-42', description: 'Lightweight black running shoes, size 42', price: 89.99, currency: 'USD', stock_quantity: 30, category: 'footwear' },
  { name: 'Denim Jacket', sku: 'JACKET-DNM-L', description: 'Classic denim jacket, large size', price: 79.99, currency: 'USD', stock_quantity: 20, category: 'clothing' },
  { name: 'Canvas Backpack', sku: 'BAG-CANVAS-GRN', description: 'Durable green canvas backpack with multiple compartments', price: 49.99, currency: 'USD', stock_quantity: 40, category: 'accessories' },
  { name: 'Wireless Earbuds', sku: 'AUDIO-EARBUD-01', description: 'True wireless earbuds with noise cancellation', price: 59.99, currency: 'USD', stock_quantity: 100, category: 'electronics' },
  { name: 'Stainless Water Bottle', sku: 'BOTTLE-SS-750', description: '750ml stainless steel insulated water bottle', price: 24.99, currency: 'USD', stock_quantity: 75, category: 'accessories' },
  { name: 'Wool Beanie', sku: 'HAT-BEANIE-BLK', description: 'Warm black wool beanie hat', price: 19.99, currency: 'USD', stock_quantity: 60, category: 'clothing' },
  { name: 'Leather Belt', sku: 'BELT-LTH-BRN-M', description: 'Brown genuine leather belt, medium size', price: 34.99, currency: 'USD', stock_quantity: 45, category: 'accessories' },
]

export function initDb(path?: string): Database.Database {
  const db = new Database(path ?? ':memory:')
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA)

  // Seed products if table is empty
  const count = db.prepare('SELECT COUNT(*) as cnt FROM products').get() as { cnt: number }
  if (count.cnt === 0) {
    const insert = db.prepare(
      'INSERT INTO products (name, sku, description, price, currency, stock_quantity, category) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    const seedAll = db.transaction(() => {
      for (const p of SEED_PRODUCTS) {
        insert.run(p.name, p.sku, p.description, p.price, p.currency, p.stock_quantity, p.category)
      }
    })
    seedAll()
  }

  return db
}

export function getProducts(db: Database.Database): Product[] {
  return db.prepare('SELECT * FROM products').all() as Product[]
}

export function searchProducts(
  db: Database.Database,
  keyword?: string,
  category?: string,
  maxPrice?: number,
): Product[] {
  const conditions: string[] = []
  const params: unknown[] = []

  if (keyword) {
    conditions.push('(name LIKE ? OR description LIKE ? OR sku LIKE ?)')
    const like = `%${keyword}%`
    params.push(like, like, like)
  }
  if (category) {
    conditions.push('category = ?')
    params.push(category)
  }
  if (maxPrice !== undefined) {
    conditions.push('price <= ?')
    params.push(maxPrice)
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  return db.prepare(`SELECT * FROM products ${where}`).all(...params) as Product[]
}

export function findProductByNameOrSku(
  db: Database.Database,
  q: string,
): Product | undefined {
  // Exact SKU match first
  const bySku = db.prepare('SELECT * FROM products WHERE sku = ?').get(q) as Product | undefined
  if (bySku) return bySku

  // Fuzzy name match
  return db.prepare('SELECT * FROM products WHERE name LIKE ? LIMIT 1').get(`%${q}%`) as Product | undefined
}

export function deductStock(
  db: Database.Database,
  productId: number,
  quantity: number,
): boolean {
  const result = db.prepare(
    'UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?',
  ).run(quantity, productId, quantity)
  return result.changes > 0
}

export function createOrder(
  db: Database.Database,
  order: {
    deal_id: string
    session_id: string
    total: number
    currency: string
    shipping_address?: string
    items: Array<{ product_id: number; quantity: number; unit_price: number }>
  },
): void {
  const insertOrder = db.prepare(
    'INSERT INTO orders (deal_id, session_id, total, currency, shipping_address) VALUES (?, ?, ?, ?, ?)',
  )
  const insertItem = db.prepare(
    'INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (?, ?, ?, ?)',
  )

  db.transaction(() => {
    const result = insertOrder.run(
      order.deal_id, order.session_id, order.total, order.currency, order.shipping_address ?? null,
    )
    const orderId = result.lastInsertRowid
    for (const item of order.items) {
      insertItem.run(orderId, item.product_id, item.quantity, item.unit_price)
    }
  })()
}
