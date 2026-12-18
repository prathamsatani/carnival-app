// Dev only: sample menu and guests. Safe to run twice.
import { pool, migrate } from "../server/db";

await migrate();
const menu = [
  ["Samosa (2)", "Snacks", ["Vegetarian"], 4, 60], ["Fries", "Snacks", ["Vegan"], 3, null],
  ["Pav bhaji", "Mains", ["Vegetarian"], 8, 40], ["Masala chai", "Drinks", ["Contains dairy"], 2, null],
  ["Gulab jamun", "Desserts", ["Vegetarian", "Contains dairy"], 3, 30],
] as const;
for (const [name, category, tags, price, stock] of menu)
  await pool.query(`INSERT INTO menu_items (name, category, tags, price, stock)
                    SELECT $1,$2,$3,$4,$5 WHERE NOT EXISTS (SELECT 1 FROM menu_items WHERE name = $1)`,
    [name, category, tags, price, stock]);
const guests = [
  ["seed-1", "Priya Shah", "+16175550101", "2026-11-20T18:00:00Z"],
  ["seed-2", "Raj Patel", "+16175550102", "2026-12-10T18:00:00Z"],
  ["seed-3", "Mira Patel", "+16175550102", "2026-12-10T18:05:00Z"],
  ["seed-4", "Arjun Mehta", "+16175550104", "2026-12-15T12:00:00Z"],
];
for (const [id, name, mobile, at] of guests)
  await pool.query(`INSERT INTO attendees (response_id, full_name, mobile_key, registered_at, source)
                    VALUES ($1,$2,$3,$4,'sparsh') ON CONFLICT DO NOTHING`, [id, name, mobile, at]);
await pool.query("UPDATE settings SET early_bird_bonus = 20, early_bird_cutoff = '2026-12-01T00:00:00-05:00' WHERE early_bird_cutoff IS NULL");
console.log("Seeded");
await pool.end();
