-- Read-only representative SQL. user_id=1 is the original demo account.
-- The app uses authenticated IDs and also checks image rights.
USE artchive;
WITH color_by_art AS (
 SELECT artwork_id,color_family,SUM(color_ratio) AS ratio
 FROM artwork_color GROUP BY artwork_id,color_family
), color_sim AS (
 SELECT c.artwork_id,SUM(LEAST(c.ratio,p.preference_score)) AS score
 FROM color_by_art c JOIN user_preference p
 ON p.user_id=1 AND p.preference_type='color' AND p.preference_value=c.color_family
 GROUP BY c.artwork_id
), emotion_sim AS (
 SELECT r.artwork_id,SUM(LEAST(r.emotion_ratio,p.preference_score)) AS score
 FROM artwork_emotion_ratio r JOIN emotion e ON r.emotion_id=e.emotion_id
 JOIN user_preference p ON p.user_id=1 AND p.preference_type='emotion' AND p.preference_value=e.emotion_name
 GROUP BY r.artwork_id
)
SELECT a.artwork_id,a.title,
       ROUND(100*(0.5*COALESCE(c.score,0)+0.3*COALESCE(e.score,0)+0.2*COALESCE(p.preference_score,0)),2) AS recommendation_score
FROM artwork a LEFT JOIN color_sim c ON a.artwork_id=c.artwork_id
LEFT JOIN emotion_sim e ON a.artwork_id=e.artwork_id
LEFT JOIN art_style s ON a.style_id=s.style_id
LEFT JOIN user_preference p ON p.user_id=1 AND p.preference_type='style' AND p.preference_value=s.style_name
WHERE EXISTS (SELECT 1 FROM artwork_color ac WHERE ac.artwork_id=a.artwork_id)
AND EXISTS (SELECT 1 FROM artwork_emotion_ratio er WHERE er.artwork_id=a.artwork_id)
AND NOT EXISTS (SELECT 1 FROM user_feedback f WHERE f.user_id=1 AND f.artwork_id=a.artwork_id)
ORDER BY recommendation_score DESC,a.artwork_id LIMIT 10;

-- Artwork-to-artwork similarity (reference: demo artwork MoMA_79802).
WITH color_by_art AS (
 SELECT artwork_id,color_family,SUM(color_ratio) AS ratio
 FROM artwork_color GROUP BY artwork_id,color_family
), color_sim AS (
 SELECT a.artwork_id,SUM(LEAST(a.ratio,b.ratio)) AS score
 FROM color_by_art a JOIN color_by_art b ON a.color_family=b.color_family
 WHERE b.artwork_id='MoMA_79802' GROUP BY a.artwork_id
), emotion_sim AS (
 SELECT a.artwork_id,SUM(LEAST(a.emotion_ratio,b.emotion_ratio)) AS score
 FROM artwork_emotion_ratio a JOIN artwork_emotion_ratio b ON a.emotion_id=b.emotion_id
 WHERE b.artwork_id='MoMA_79802' GROUP BY a.artwork_id
)
SELECT a.artwork_id,a.title,
 ROUND(100*(0.5*COALESCE(c.score,0)+0.3*COALESCE(e.score,0)+0.2*IF(a.style_id=b.style_id,1,0)),2) AS similarity_score
FROM artwork a JOIN artwork b ON b.artwork_id='MoMA_79802'
LEFT JOIN color_sim c ON a.artwork_id=c.artwork_id
LEFT JOIN emotion_sim e ON a.artwork_id=e.artwork_id
WHERE a.artwork_id<>b.artwork_id
AND EXISTS (SELECT 1 FROM artwork_color x WHERE x.artwork_id=a.artwork_id)
AND EXISTS (SELECT 1 FROM artwork_color x WHERE x.artwork_id=b.artwork_id)
AND EXISTS (SELECT 1 FROM artwork_emotion_ratio x WHERE x.artwork_id=a.artwork_id)
AND EXISTS (SELECT 1 FROM artwork_emotion_ratio x WHERE x.artwork_id=b.artwork_id)
ORDER BY similarity_score DESC,a.artwork_id LIMIT 10;
