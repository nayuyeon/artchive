-- ARTCHIVE / TiDB Cloud. 2026-12-04 metadata exports.
-- For a NEW, empty database only. No DROP or data deletion.
-- Column/index/FK definitions reconstructed from CSV; table options and exact SHOW CREATE output not exported.
-- TiDB permits the existing per-table FK names; for MySQL portability, rename them schema-wide uniquely.
CREATE DATABASE IF NOT EXISTS artchive;
USE artchive;

CREATE TABLE `museum` (
  `museum_id` int NOT NULL AUTO_INCREMENT,
  `museum_name` varchar(200) NOT NULL,
  `country` varchar(100) NULL,
  `city` varchar(100) NULL,
  `website` varchar(500) NULL,
  PRIMARY KEY (`museum_id`),
  UNIQUE KEY `museum_name` (`museum_name`)
);

CREATE TABLE `artist` (
  `artist_id` int NOT NULL AUTO_INCREMENT,
  `artist_name` varchar(200) NOT NULL,
  PRIMARY KEY (`artist_id`)
);

CREATE TABLE `art_style` (
  `style_id` int NOT NULL AUTO_INCREMENT,
  `style_name` varchar(100) NOT NULL,
  `style_name_kr` varchar(100) NULL,
  PRIMARY KEY (`style_id`),
  UNIQUE KEY `style_name` (`style_name`)
);

CREATE TABLE `emotion` (
  `emotion_id` int NOT NULL AUTO_INCREMENT,
  `emotion_name` varchar(50) NOT NULL,
  `emotion_name_kr` varchar(50) NOT NULL,
  PRIMARY KEY (`emotion_id`),
  UNIQUE KEY `emotion_name` (`emotion_name`)
);

CREATE TABLE `users` (
  `user_id` int NOT NULL AUTO_INCREMENT,
  `nickname` varchar(50) NOT NULL,
  `email` varchar(255) NOT NULL,
  `created_at` datetime NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`),
  UNIQUE KEY `email` (`email`)
);

CREATE TABLE `artwork` (
  `artwork_id` varchar(30) NOT NULL,
  `artist_id` int NOT NULL,
  `museum_id` int NOT NULL,
  `style_id` int NULL,
  `title` varchar(500) NOT NULL,
  `creation_year_start` smallint NULL,
  `creation_year_end` smallint NULL,
  `image_url` text NULL,
  `image_license` varchar(100) NULL,
  `source_url` text NULL,
  `is_on_view` tinyint(1) NULL,
  `gallery` varchar(200) NULL,
  `artemis_id` varchar(500) NULL,
  PRIMARY KEY (`artwork_id`),
  KEY `fk_1` (`artist_id`),
  KEY `fk_2` (`museum_id`),
  KEY `fk_3` (`style_id`),
  CONSTRAINT `fk_1` FOREIGN KEY (`artist_id`) REFERENCES `artist` (`artist_id`) ON UPDATE NO ACTION ON DELETE NO ACTION,
  CONSTRAINT `fk_2` FOREIGN KEY (`museum_id`) REFERENCES `museum` (`museum_id`) ON UPDATE NO ACTION ON DELETE NO ACTION,
  CONSTRAINT `fk_3` FOREIGN KEY (`style_id`) REFERENCES `art_style` (`style_id`) ON UPDATE NO ACTION ON DELETE NO ACTION
);

CREATE TABLE `artwork_emotion` (
  `artwork_id` varchar(30) NOT NULL,
  `emotion_id` int NOT NULL,
  `response_count` int unsigned NOT NULL,
  PRIMARY KEY (`artwork_id`, `emotion_id`),
  KEY `fk_2` (`emotion_id`),
  CONSTRAINT `fk_1` FOREIGN KEY (`artwork_id`) REFERENCES `artwork` (`artwork_id`) ON UPDATE NO ACTION ON DELETE NO ACTION,
  CONSTRAINT `fk_2` FOREIGN KEY (`emotion_id`) REFERENCES `emotion` (`emotion_id`) ON UPDATE NO ACTION ON DELETE NO ACTION
);

CREATE TABLE `artwork_color` (
  `artwork_id` varchar(30) NOT NULL,
  `color_rank` tinyint unsigned NOT NULL,
  `hex_code` char(7) NOT NULL,
  `hue` decimal(5,2) NULL,
  `saturation` decimal(5,2) NOT NULL,
  `lightness` decimal(5,2) NOT NULL,
  `color_ratio` decimal(7,6) NOT NULL,
  `color_family` varchar(20) NOT NULL,
  PRIMARY KEY (`artwork_id`, `color_rank`),
  CONSTRAINT `fk_1` FOREIGN KEY (`artwork_id`) REFERENCES `artwork` (`artwork_id`) ON UPDATE NO ACTION ON DELETE NO ACTION
);

CREATE TABLE `artwork_color_stats` (
  `artwork_id` varchar(30) NOT NULL,
  `average_saturation` decimal(5,2) NOT NULL,
  `average_lightness` decimal(5,2) NOT NULL,
  `analysis_source_url` text NULL,
  `analysis_method` varchar(100) NULL,
  PRIMARY KEY (`artwork_id`),
  CONSTRAINT `fk_1` FOREIGN KEY (`artwork_id`) REFERENCES `artwork` (`artwork_id`) ON UPDATE NO ACTION ON DELETE NO ACTION
);

CREATE TABLE `user_feedback` (
  `user_id` int NOT NULL,
  `artwork_id` varchar(30) NOT NULL,
  `rating` tinyint unsigned NULL,
  `is_liked` tinyint(1) NULL DEFAULT 0,
  `updated_at` datetime NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`, `artwork_id`),
  KEY `fk_2` (`artwork_id`),
  CONSTRAINT `fk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON UPDATE NO ACTION ON DELETE NO ACTION,
  CONSTRAINT `fk_2` FOREIGN KEY (`artwork_id`) REFERENCES `artwork` (`artwork_id`) ON UPDATE NO ACTION ON DELETE NO ACTION
);

CREATE TABLE `collection` (
  `collection_id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `collection_name` varchar(100) NOT NULL,
  `description` text NULL,
  `created_at` datetime NULL DEFAULT CURRENT_TIMESTAMP,
  `is_public` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`collection_id`),
  KEY `fk_1` (`user_id`),
  CONSTRAINT `fk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON UPDATE NO ACTION ON DELETE NO ACTION
);

CREATE TABLE `collection_artwork` (
  `collection_id` int NOT NULL,
  `artwork_id` varchar(30) NOT NULL,
  `saved_at` datetime NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`collection_id`, `artwork_id`),
  KEY `fk_2` (`artwork_id`),
  CONSTRAINT `fk_1` FOREIGN KEY (`collection_id`) REFERENCES `collection` (`collection_id`) ON UPDATE NO ACTION ON DELETE NO ACTION,
  CONSTRAINT `fk_2` FOREIGN KEY (`artwork_id`) REFERENCES `artwork` (`artwork_id`) ON UPDATE NO ACTION ON DELETE NO ACTION
);

CREATE TABLE `collection_like` (
  `user_id` int NOT NULL,
  `collection_id` int NOT NULL,
  `created_at` datetime NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`, `collection_id`),
  KEY `fk_2` (`collection_id`),
  CONSTRAINT `fk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT `fk_2` FOREIGN KEY (`collection_id`) REFERENCES `collection` (`collection_id`) ON UPDATE NO ACTION ON DELETE CASCADE
);
