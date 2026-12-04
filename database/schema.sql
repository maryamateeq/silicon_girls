CREATE DATABASE IF NOT EXISTS bol_ke_likho CHARACTER SET utf8mb4;
USE bol_ke_likho;

CREATE TABLE IF NOT EXISTS customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  normalized_name VARCHAR(100) NOT NULL,
  phone_number VARCHAR(20),
  sms_consent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX (normalized_name)
);

CREATE TABLE IF NOT EXISTS transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  client_transaction_id VARCHAR(64) NOT NULL UNIQUE,
  customer_id INT NOT NULL,
  amount DECIMAL(12,2) NOT NULL CHECK (amount > 0),
  type ENUM('CREDIT_GIVEN','PAYMENT_RECEIVED') NOT NULL,
  original_text VARCHAR(500),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  INDEX (customer_id, created_at)
);

CREATE TABLE IF NOT EXISTS payment_promises (
  id INT AUTO_INCREMENT PRIMARY KEY,
  customer_id INT NOT NULL,
  promised_amount DECIMAL(12,2) NOT NULL CHECK (promised_amount > 0),
  fulfilled_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  promise_date DATE NOT NULL,
  status ENUM('PENDING','PARTIALLY_FULFILLED','FULFILLED','MISSED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  notes VARCHAR(500),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  INDEX (status, promise_date)
);

CREATE TABLE IF NOT EXISTS reminder_settings (
  id INT PRIMARY KEY,
  automatic_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_days VARCHAR(50) NOT NULL DEFAULT '0,3,7',
  max_reminders INT NOT NULL DEFAULT 3,
  quiet_hours_start TIME NOT NULL DEFAULT '21:00',
  quiet_hours_end TIME NOT NULL DEFAULT '09:00',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
INSERT IGNORE INTO reminder_settings (id) VALUES (1);

CREATE TABLE IF NOT EXISTS reminder_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  customer_id INT NOT NULL,
  promise_id INT NULL,
  scheduled_event VARCHAR(20) NULL,
  channel VARCHAR(10) NOT NULL DEFAULT 'SMS',
  message VARCHAR(500) NOT NULL,
  status ENUM('PENDING_APPROVAL','QUEUED','SIMULATED','SENT','DELIVERED','FAILED','CANCELLED') NOT NULL,
  scheduled_at TIMESTAMP NULL,
  sent_at TIMESTAMP NULL,
  provider_message_id VARCHAR(100),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (promise_id) REFERENCES payment_promises(id),
  UNIQUE KEY one_per_event (promise_id, scheduled_event)
);
