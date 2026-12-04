-- Read-only validation. No personal emails or passwords selected.
USE artchive;
SELECT TABLE_TYPE,COUNT(*) AS object_count FROM information_schema.TABLES
WHERE TABLE_SCHEMA='artchive' GROUP BY TABLE_TYPE;
SELECT 'artwork' AS entity,COUNT(*) AS row_count FROM artwork
UNION ALL SELECT 'artist',COUNT(*) FROM artist
UNION ALL SELECT 'museum',COUNT(*) FROM museum
UNION ALL SELECT 'art_style',COUNT(*) FROM art_style
UNION ALL SELECT 'emotion',COUNT(*) FROM emotion
UNION ALL SELECT 'artwork_emotion',COUNT(*) FROM artwork_emotion
UNION ALL SELECT 'artwork_color',COUNT(*) FROM artwork_color
UNION ALL SELECT 'artwork_color_stats',COUNT(*) FROM artwork_color_stats;
-- Expected snapshot: 256/124/4/24/9; color 730; stats 146.
-- Ratio anomalies: rounding tolerance for stored decimals.
SELECT artwork_id,SUM(color_ratio) AS total_ratio,COUNT(*) AS palette_count
FROM artwork_color GROUP BY artwork_id
HAVING ABS(SUM(color_ratio)-1)>0.001 OR COUNT(*)<>5;
SELECT artwork_id,SUM(emotion_ratio) AS total_ratio
FROM artwork_emotion_ratio GROUP BY artwork_id
HAVING SUM(emotion_ratio) IS NULL OR ABS(SUM(emotion_ratio)-1)>0.001;
SELECT user_id,preference_type,SUM(preference_score) AS total_ratio
FROM user_preference GROUP BY user_id,preference_type
HAVING SUM(preference_score) IS NULL OR ABS(SUM(preference_score)-1)>0.001;
SELECT COUNT(*) AS foreign_key_count FROM information_schema.KEY_COLUMN_USAGE
WHERE TABLE_SCHEMA='artchive' AND REFERENCED_TABLE_NAME IS NOT NULL;
SELECT COUNT(*) AS index_count FROM (
 SELECT DISTINCT TABLE_NAME,INDEX_NAME FROM information_schema.STATISTICS
 WHERE TABLE_SCHEMA='artchive'
) i;
-- Expected: 14 foreign-key columns and 25 distinct indexes.
SELECT COUNT(*) AS public_collection_count FROM collection WHERE is_public=TRUE;

-- Korean style label coverage; expected 24/24 for the current dataset.
SELECT COUNT(*) AS total_styles,
       SUM(CASE WHEN NULLIF(TRIM(style_name_kr),'') IS NOT NULL THEN 1 ELSE 0 END) AS translated_styles
FROM art_style;
SELECT style_id,style_name FROM art_style WHERE NULLIF(TRIM(style_name_kr),'') IS NULL;
