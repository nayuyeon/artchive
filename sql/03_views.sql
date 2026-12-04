-- From information_schema.VIEWS export (2026-12-04).
-- Formatting and alias qualification normalized; calculation unchanged.
USE artchive;
CREATE VIEW artwork_emotion_ratio AS
SELECT artwork_id, emotion_id,
       CAST(response_count AS DECIMAL(18,8)) /
       NULLIF(SUM(response_count) OVER (PARTITION BY artwork_id),0) AS emotion_ratio
FROM artwork_emotion;

CREATE VIEW user_preference AS
SELECT f.user_id, 'color' AS preference_type, c.color_family AS preference_value,
       SUM(c.color_ratio) / NULLIF(SUM(SUM(c.color_ratio)) OVER (PARTITION BY f.user_id),0) AS preference_score
FROM user_feedback f JOIN artwork_color c ON f.artwork_id=c.artwork_id
WHERE f.is_liked=TRUE
GROUP BY f.user_id,c.color_family
UNION ALL
SELECT f.user_id,'emotion',e.emotion_name,AVG(ae.emotion_ratio)
FROM user_feedback f JOIN artwork_emotion_ratio ae ON f.artwork_id=ae.artwork_id
JOIN emotion e ON ae.emotion_id=e.emotion_id
WHERE f.is_liked=TRUE
GROUP BY f.user_id,e.emotion_name
UNION ALL
SELECT f.user_id,'style',s.style_name,COUNT(1)*1.0/SUM(COUNT(1)) OVER (PARTITION BY f.user_id)
FROM user_feedback f JOIN artwork a ON f.artwork_id=a.artwork_id
JOIN art_style s ON a.style_id=s.style_id
WHERE f.is_liked=TRUE
GROUP BY f.user_id,s.style_name;
