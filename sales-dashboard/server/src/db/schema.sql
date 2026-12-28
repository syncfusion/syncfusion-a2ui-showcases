-- Sample retail sales data. Everything lives in the `sales` schema; app data (users, dashboards) will get its own schema.
DROP SCHEMA IF EXISTS sales CASCADE;
CREATE SCHEMA sales;

CREATE TABLE sales.meta (key text PRIMARY KEY, value text NOT NULL);

CREATE TABLE sales.regions    (id smallint PRIMARY KEY, name text NOT NULL UNIQUE);
CREATE TABLE sales.channels   (id smallint PRIMARY KEY, name text NOT NULL UNIQUE);
CREATE TABLE sales.brands     (id smallint PRIMARY KEY, name text NOT NULL UNIQUE);
CREATE TABLE sales.categories (id smallint PRIMARY KEY, name text NOT NULL UNIQUE);

CREATE TABLE sales.products (
  id          int PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  brand_id    smallint NOT NULL,
  category_id smallint NOT NULL,
  unit_price  numeric(10,2) NOT NULL CHECK (unit_price > 0),
  unit_cost   numeric(10,2) NOT NULL CHECK (unit_cost >= 0)
);

CREATE TABLE sales.customers (
  id         int PRIMARY KEY,
  name       text NOT NULL,
  segment    text NOT NULL CHECK (segment IN ('Consumer', 'Small Business', 'Enterprise')),
  region_id  smallint NOT NULL,
  created_at date NOT NULL
);

CREATE TABLE sales.orders (
  id          int PRIMARY KEY,
  order_date  date NOT NULL,
  customer_id int NOT NULL,
  region_id   smallint NOT NULL,
  channel_id  smallint NOT NULL,
  status      text NOT NULL CHECK (status IN ('delivered', 'shipped', 'processing', 'on_hold', 'cancelled'))
);

CREATE TABLE sales.order_lines (
  id         int PRIMARY KEY,
  order_id   int NOT NULL,
  product_id int NOT NULL,
  qty        int NOT NULL CHECK (qty > 0),
  unit_price numeric(10,2) NOT NULL CHECK (unit_price > 0),
  discount   numeric(4,3) NOT NULL DEFAULT 0 CHECK (discount >= 0 AND discount < 1)
);

CREATE TABLE sales.returns (
  id            int PRIMARY KEY,
  order_line_id int NOT NULL,
  return_date   date NOT NULL,
  qty           int NOT NULL CHECK (qty > 0),
  reason        text NOT NULL
);

CREATE TABLE sales.targets (
  month            date NOT NULL CHECK (extract(day FROM month) = 1),
  region_id        smallint NOT NULL,
  brand_id         smallint NOT NULL,
  target_net_sales numeric(12,2) NOT NULL CHECK (target_net_sales >= 0),
  PRIMARY KEY (month, region_id, brand_id)
);
