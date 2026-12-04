-- Read-only public collection queries; separate aggregates avoid fan-out.
USE artchive;
SELECT c.collection_id,c.collection_name,u.nickname,
       COALESCE(a.artwork_count,0) AS artwork_count,
       COALESCE(l.like_count,0) AS like_count
FROM collection c JOIN users u ON c.user_id=u.user_id
LEFT JOIN (SELECT collection_id,COUNT(*) AS artwork_count FROM collection_artwork GROUP BY collection_id) a ON c.collection_id=a.collection_id
LEFT JOIN (SELECT collection_id,COUNT(*) AS like_count FROM collection_like GROUP BY collection_id) l ON c.collection_id=l.collection_id
WHERE c.is_public=TRUE
ORDER BY like_count DESC,c.created_at DESC,c.collection_id;

-- Compare the original demo users; missing categories are not treated as evidence of similarity.
WITH coverage AS (
 SELECT user_id,COUNT(DISTINCT preference_type) AS n
 FROM user_preference WHERE preference_score IS NOT NULL GROUP BY user_id
), similarity AS (
 SELECT b.user_id,a.preference_type,SUM(LEAST(a.preference_score,b.preference_score)) AS score
 FROM user_preference a JOIN user_preference b
 ON a.preference_type=b.preference_type AND a.preference_value=b.preference_value
 WHERE a.user_id=1 AND b.user_id IN (2,3)
 GROUP BY b.user_id,a.preference_type
)
SELECT u.user_id,u.nickname,
 CASE WHEN p.n=3 AND v.n=3 THEN ROUND(100*COALESCE(SUM(CASE s.preference_type
 WHEN 'color' THEN 0.5*s.score WHEN 'emotion' THEN 0.3*s.score WHEN 'style' THEN 0.2*s.score ELSE 0 END),0),2)
 ELSE NULL END AS total_similarity
FROM users u LEFT JOIN similarity s ON u.user_id=s.user_id
LEFT JOIN coverage p ON p.user_id=1 LEFT JOIN coverage v ON v.user_id=u.user_id
WHERE u.user_id IN (2,3)
GROUP BY u.user_id,u.nickname,p.n,v.n
ORDER BY total_similarity DESC,u.user_id;
