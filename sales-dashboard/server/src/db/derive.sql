-- Runs after the raw rows are loaded: keys, the ledger every metric reads from, indexes and the read-only role.

ALTER TABLE sales.products    ADD FOREIGN KEY (brand_id) REFERENCES sales.brands, ADD FOREIGN KEY (category_id) REFERENCES sales.categories;
ALTER TABLE sales.customers   ADD FOREIGN KEY (region_id) REFERENCES sales.regions;
ALTER TABLE sales.orders      ADD FOREIGN KEY (customer_id) REFERENCES sales.customers, ADD FOREIGN KEY (region_id) REFERENCES sales.regions, ADD FOREIGN KEY (channel_id) REFERENCES sales.channels;
ALTER TABLE sales.order_lines ADD FOREIGN KEY (order_id) REFERENCES sales.orders, ADD FOREIGN KEY (product_id) REFERENCES sales.products;
ALTER TABLE sales.returns     ADD FOREIGN KEY (order_line_id) REFERENCES sales.order_lines;
ALTER TABLE sales.targets     ADD FOREIGN KEY (region_id) REFERENCES sales.regions, ADD FOREIGN KEY (brand_id) REFERENCES sales.brands;

-- The ledger: one row per sold line (dated by order date) and one per return (dated by return date),
-- for qualifying orders only (delivered or shipped). Every metric formula is a sum over these rows,
-- so "returns count in the month of the return" holds everywhere without extra logic.
CREATE TABLE sales.fact_ledger AS
SELECT 'sale'::text                        AS kind,
       o.order_date                        AS day,
       o.id                                AS order_id,
       l.id                                AS line_id,
       l.product_id,
       p.brand_id,
       p.category_id,
       o.customer_id,
       c.segment,
       o.region_id,
       o.channel_id,
       l.qty,
       0                                   AS returned_qty,
       l.qty * l.unit_price                AS gross,
       l.qty * l.unit_price * l.discount   AS discount,
       0::numeric                          AS returns_value,
       l.qty * p.unit_cost                 AS cost,
       NULL::text                          AS reason
FROM sales.order_lines l
JOIN sales.orders o    ON o.id = l.order_id
JOIN sales.products p  ON p.id = l.product_id
JOIN sales.customers c ON c.id = o.customer_id
WHERE o.status IN ('delivered', 'shipped')
UNION ALL
SELECT 'return', r.return_date, o.id, l.id, l.product_id, p.brand_id, p.category_id, o.customer_id, c.segment, o.region_id, o.channel_id,
       0, r.qty, 0, 0,
       r.qty * l.unit_price * (1 - l.discount),
       -(r.qty * p.unit_cost),
       r.reason
FROM sales.returns r
JOIN sales.order_lines l ON l.id = r.order_line_id
JOIN sales.orders o      ON o.id = l.order_id
JOIN sales.products p    ON p.id = l.product_id
JOIN sales.customers c   ON c.id = o.customer_id
WHERE o.status IN ('delivered', 'shipped');

COMMENT ON TABLE sales.fact_ledger IS 'Derived at seed time from orders, order_lines, returns, products and customers. Qualifying orders only. Sale rows are dated by order date, return rows by return date.';

CREATE INDEX fact_ledger_day          ON sales.fact_ledger (day);
CREATE INDEX fact_ledger_region_day   ON sales.fact_ledger (region_id, day);
CREATE INDEX fact_ledger_customer     ON sales.fact_ledger (customer_id);
CREATE INDEX orders_date              ON sales.orders (order_date);
CREATE INDEX orders_customer          ON sales.orders (customer_id);
CREATE INDEX order_lines_order        ON sales.order_lines (order_id);
CREATE INDEX returns_line             ON sales.returns (order_line_id);

-- Every tool query runs as this role inside a read-only transaction.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_reader') THEN CREATE ROLE app_reader NOLOGIN; END IF;
END $$;
GRANT USAGE ON SCHEMA sales TO app_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA sales TO app_reader;

ANALYZE;
