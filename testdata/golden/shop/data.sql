-- Golden dataset for compiler tests. Small enough to check numbers by hand.
ATTACH ':memory:' AS shop;
CREATE TABLE shop.main.customers (customer_id INTEGER, name VARCHAR, country VARCHAR, segment VARCHAR);
INSERT INTO shop.main.customers VALUES
  (1, 'Anna', 'DE', 'Consumer'), (2, 'Ben', 'DE', 'Business'), (3, 'Chloé', 'FR', 'Consumer'),
  (4, 'Dario', 'IT', 'Business'), (5, 'Eve', 'FR', 'Consumer');
CREATE TABLE shop.main.products (product_id INTEGER, name VARCHAR, category VARCHAR, price DECIMAL(10,2));
INSERT INTO shop.main.products VALUES
  (10, 'Widget Pro', 'Hardware', 120.00), (11, 'Widget Mini', 'Hardware', 40.00),
  (12, 'Support Plan', 'Services', 300.00), (13, 'Xtra Cable', 'Accessories', 10.00);
CREATE TABLE shop.main.orders (order_id INTEGER, customer_id INTEGER, order_date DATE, status VARCHAR);
INSERT INTO shop.main.orders VALUES
  (100, 1, DATE '2023-01-15', 'shipped'), (101, 2, DATE '2023-02-10', 'shipped'),
  (102, 3, DATE '2023-06-05', 'cancelled'), (103, 1, DATE '2023-12-20', 'shipped'),
  (104, 4, DATE '2024-01-08', 'shipped'), (105, 2, DATE '2024-02-14', 'shipped'),
  (106, 3, DATE '2024-02-28', 'shipped'), (107, 1, DATE '2024-06-01', 'shipped'),
  (108, 4, DATE '2024-06-30', 'returned'), (109, NULL, DATE '2024-07-04', 'shipped');
CREATE TABLE shop.main.order_lines (order_id INTEGER, line_no INTEGER, product_id INTEGER, quantity INTEGER, amount DECIMAL(10,2));
INSERT INTO shop.main.order_lines VALUES
  (100, 1, 10, 1, 120.00), (100, 2, 13, 3, 30.00),
  (101, 1, 12, 1, 300.00),
  (102, 1, 11, 2, 80.00),
  (103, 1, 10, 2, 240.00), (103, 2, 11, 1, 40.00),
  (104, 1, 12, 2, 600.00), (104, 2, 13, 5, 50.00),
  (105, 1, 10, 1, 115.00),
  (106, 1, 11, 3, 120.00), (106, 2, 13, 1, 10.00),
  (107, 1, 10, 1, 120.00), (107, 2, 12, 1, 300.00),
  (108, 1, 11, 1, 40.00),
  (109, 1, 13, 2, 20.00);
CREATE TABLE shop.main.returns (return_id INTEGER, order_id INTEGER, return_date DATE, amount DECIMAL(10,2));
INSERT INTO shop.main.returns VALUES
  (1, 103, DATE '2024-01-05', 40.00), (2, 108, DATE '2024-07-10', 40.00);
