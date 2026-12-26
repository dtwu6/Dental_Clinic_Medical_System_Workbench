-- 自动生成：与 TableRegistry 保持一致
-- 用法：Spring Boot 启动时由 app.schema.init=true 执行
CREATE DATABASE IF NOT EXISTS dental_clinic DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE dental_clinic;

CREATE TABLE IF NOT EXISTS `sys_user` (
  `id` BIGINT PRIMARY KEY,
  `username` VARCHAR(64),
  `password` VARCHAR(128),
  `role` VARCHAR(16),
  `real_name` VARCHAR(64),
  `phone` VARCHAR(32),
  `status` TINYINT,
  `is_owner` TINYINT,
  `remark` VARCHAR(120),
  `created_by` BIGINT,
  `last_login_at` VARCHAR(32),
  `created_at` VARCHAR(32),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_sys_user_role` ON `sys_user` (`role`);
CREATE INDEX `idx_sys_user_phone` ON `sys_user` (`phone`);
CREATE INDEX `idx_sys_user_username` ON `sys_user` (`username`);

CREATE TABLE IF NOT EXISTS `patient` (
  `id` BIGINT PRIMARY KEY,
  `user_id` BIGINT,
  `gender` TINYINT,
  `birthday` VARCHAR(16),
  `allergy` VARCHAR(255),
  `history` VARCHAR(1000),
  `created_at` VARCHAR(32),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_patient_user_id` ON `patient` (`user_id`);

CREATE TABLE IF NOT EXISTS `doctor` (
  `id` BIGINT PRIMARY KEY,
  `user_id` BIGINT,
  `dept_id` BIGINT,
  `title` VARCHAR(32),
  `education` VARCHAR(16),
  `years` INT,
  `specialty` JSON,
  `intro` TEXT,
  `nation` VARCHAR(32),
  `politics` VARCHAR(32),
  `id_card` VARCHAR(32),
  `gender` TINYINT,
  `birthday` VARCHAR(16),
  `status` TINYINT,
  `sort` INT,
  `created_at` VARCHAR(32),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_doctor_dept_id` ON `doctor` (`dept_id`);
CREATE INDEX `idx_doctor_status` ON `doctor` (`status`);

CREATE TABLE IF NOT EXISTS `department` (
  `id` BIGINT PRIMARY KEY,
  `name` VARCHAR(64),
  `code` VARCHAR(32),
  `descr` VARCHAR(255),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `schedule` (
  `id` BIGINT PRIMARY KEY,
  `doctor_id` BIGINT,
  `date` VARCHAR(16),
  `start` VARCHAR(8),
  `end` VARCHAR(8),
  `slot` VARCHAR(24),
  `capacity` INT,
  `booked` INT,
  `suspended` TINYINT,
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_schedule_doctor_id` ON `schedule` (`doctor_id`);
CREATE INDEX `idx_schedule_date` ON `schedule` (`date`);

CREATE TABLE IF NOT EXISTS `appointment` (
  `id` BIGINT PRIMARY KEY,
  `no` VARCHAR(32),
  `patient_id` BIGINT,
  `doctor_id` BIGINT,
  `schedule_id` BIGINT,
  `date` VARCHAR(16),
  `slot` VARCHAR(24),
  `purpose` VARCHAR(32),
  `status` VARCHAR(16),
  `source` VARCHAR(16),
  `created_at` VARCHAR(32),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_appointment_patient_id` ON `appointment` (`patient_id`);
CREATE INDEX `idx_appointment_doctor_id` ON `appointment` (`doctor_id`);
CREATE INDEX `idx_appointment_status` ON `appointment` (`status`);
CREATE INDEX `idx_appointment_date` ON `appointment` (`date`);

CREATE TABLE IF NOT EXISTS `medical_case` (
  `id` BIGINT PRIMARY KEY,
  `case_no` VARCHAR(32),
  `patient_id` BIGINT,
  `doctor_id` BIGINT,
  `appointment_id` BIGINT,
  `visit_date` VARCHAR(16),
  `diagnosis` VARCHAR(255),
  `status` VARCHAR(16),
  `next_visit` VARCHAR(24),
  `created_at` VARCHAR(32),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_medical_case_patient_id` ON `medical_case` (`patient_id`);
CREATE INDEX `idx_medical_case_doctor_id` ON `medical_case` (`doctor_id`);
CREATE INDEX `idx_medical_case_status` ON `medical_case` (`status`);

CREATE TABLE IF NOT EXISTS `announcement` (
  `id` BIGINT PRIMARY KEY,
  `title` VARCHAR(160),
  `summary` VARCHAR(255),
  `target` VARCHAR(32),
  `status` VARCHAR(16),
  `top` TINYINT,
  `publish_at` VARCHAR(32),
  `views` INT,
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_announcement_status` ON `announcement` (`status`);
CREATE INDEX `idx_announcement_target` ON `announcement` (`target`);

CREATE TABLE IF NOT EXISTS `op_log` (
  `id` BIGINT PRIMARY KEY,
  `user_id` BIGINT,
  `username` VARCHAR(64),
  `role` VARCHAR(16),
  `module` VARCHAR(32),
  `action` VARCHAR(32),
  `target` VARCHAR(64),
  `detail` VARCHAR(255),
  `created_at` VARCHAR(32),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_op_log_user_id` ON `op_log` (`user_id`);
CREATE INDEX `idx_op_log_module` ON `op_log` (`module`);
CREATE INDEX `idx_op_log_created_at` ON `op_log` (`created_at`);

CREATE TABLE IF NOT EXISTS `finance_category` (
  `id` BIGINT PRIMARY KEY,
  `type` VARCHAR(8),
  `name` VARCHAR(32),
  `is_fixed` TINYINT,
  `status` TINYINT,
  `sort` INT,
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_finance_category_type` ON `finance_category` (`type`);
CREATE INDEX `idx_finance_category_status` ON `finance_category` (`status`);

CREATE TABLE IF NOT EXISTS `finance_item` (
  `id` BIGINT PRIMARY KEY,
  `name` VARCHAR(64),
  `category_id` BIGINT,
  `price` DECIMAL(10,2),
  `unit` VARCHAR(16),
  `status` TINYINT,
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_finance_item_category_id` ON `finance_item` (`category_id`);

CREATE TABLE IF NOT EXISTS `finance_bill` (
  `id` BIGINT PRIMARY KEY,
  `bill_no` VARCHAR(32),
  `type` VARCHAR(8),
  `category_id` BIGINT,
  `amount` DECIMAL(12,2),
  `occurred_on` VARCHAR(16),
  `payment_method` VARCHAR(16),
  `status` VARCHAR(16),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_finance_bill_type` ON `finance_bill` (`type`);
CREATE INDEX `idx_finance_bill_occurred_on` ON `finance_bill` (`occurred_on`);
CREATE INDEX `idx_finance_bill_status` ON `finance_bill` (`status`);

CREATE TABLE IF NOT EXISTS `finance_recurring` (
  `id` BIGINT PRIMARY KEY,
  `category_id` BIGINT,
  `amount` DECIMAL(12,2),
  `enabled` TINYINT,
  `last_generated_month` VARCHAR(8),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_finance_recurring_category_id` ON `finance_recurring` (`category_id`);

CREATE TABLE IF NOT EXISTS `finance_consumable` (
  `id` BIGINT PRIMARY KEY,
  `name` VARCHAR(80),
  `category` VARCHAR(120),
  `unit` VARCHAR(16),
  `unit_price` DECIMAL(10,2),
  `stock_qty` DECIMAL(10,2),
  `allow_decimal` TINYINT,
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_finance_consumable_name` ON `finance_consumable` (`name`);

CREATE TABLE IF NOT EXISTS `finance_consumable_category` (`idx` INT PRIMARY KEY, `value` VARCHAR(64), `payload` JSON) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS `finance_bom` (
  `id` BIGINT PRIMARY KEY,
  `item_id` BIGINT,
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_finance_bom_item_id` ON `finance_bom` (`item_id`);

CREATE TABLE IF NOT EXISTS `leave_request` (
  `id` BIGINT PRIMARY KEY,
  `doctor_id` BIGINT,
  `date` VARCHAR(16),
  `status` VARCHAR(16),
  `created_at` VARCHAR(32),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_leave_request_doctor_id` ON `leave_request` (`doctor_id`);
CREATE INDEX `idx_leave_request_status` ON `leave_request` (`status`);

CREATE TABLE IF NOT EXISTS `media` (
  `id` BIGINT PRIMARY KEY,
  `patient_id` BIGINT,
  `doctor_id` BIGINT,
  `name` VARCHAR(200),
  `kind` VARCHAR(16),
  `mime` VARCHAR(100),
  `size` BIGINT,
  `file_key` VARCHAR(120),
  `report_id` BIGINT,
  `created_at` VARCHAR(32),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_media_patient_id` ON `media` (`patient_id`);
CREATE INDEX `idx_media_kind` ON `media` (`kind`);

CREATE TABLE IF NOT EXISTS `media_report` (
  `id` BIGINT PRIMARY KEY,
  `media_id` BIGINT,
  `patient_id` BIGINT,
  `kind` VARCHAR(16),
  `created_at` VARCHAR(32),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_media_report_media_id` ON `media_report` (`media_id`);
CREATE INDEX `idx_media_report_patient_id` ON `media_report` (`patient_id`);

CREATE TABLE IF NOT EXISTS `analytics_insight` (
  `id` BIGINT PRIMARY KEY,
  `range_key` VARCHAR(16),
  `doctor_id` BIGINT,
  `category_id` BIGINT,
  `period_start` VARCHAR(16),
  `period_end` VARCHAR(16),
  `generated_at` VARCHAR(32),
  `created_by` BIGINT,
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `idx_analytics_insight_scope` ON `analytics_insight` (`range_key`, `doctor_id`, `category_id`);
CREATE INDEX `idx_analytics_insight_period` ON `analytics_insight` (`period_start`, `period_end`);

CREATE TABLE IF NOT EXISTS `clinic_profile` (
  `id` BIGINT PRIMARY KEY,
  `address` VARCHAR(120),
  `phone` VARCHAR(32),
  `hours` VARCHAR(64),
  `payload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `sys_meta` (`k` VARCHAR(32) PRIMARY KEY, `payload` JSON) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;