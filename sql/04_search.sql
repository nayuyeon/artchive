-- Read-only examples. Metadata results do not authorize image display.
USE artchive;
-- Search by title or artist.
SELECT a.artwork_id,a.title,ar.artist_name,m.museum_name,s.style_name
FROM artwork a JOIN artist ar ON a.artist_id=ar.artist_id
JOIN museum m ON a.museum_id=m.museum_id
LEFT JOIN art_style s ON a.style_id=s.style_id
WHERE a.title LIKE '%Monet%' OR ar.artist_name LIKE '%Monet%';

-- Blue >=20%, combine with an emotion filter as required.
SELECT a.artwork_id,a.title,SUM(c.color_ratio) AS blue_ratio
FROM artwork a JOIN artwork_color c ON a.artwork_id=c.artwork_id
WHERE c.color_family='blue'
GROUP BY a.artwork_id,a.title
HAVING SUM(c.color_ratio)>=0.2
ORDER BY blue_ratio DESC,a.artwork_id;

SELECT a.artwork_id,a.title,e.emotion_name,r.emotion_ratio
FROM artwork a JOIN artwork_emotion_ratio r ON a.artwork_id=r.artwork_id
JOIN emotion e ON r.emotion_id=e.emotion_id
WHERE e.emotion_name='awe' AND r.emotion_ratio>=0.2
ORDER BY r.emotion_ratio DESC,a.artwork_id;

-- Image eligibility: conservative public-domain / CC0 subset; actual display also checks source and URL.
SELECT artwork_id,title,image_license
FROM artwork
WHERE image_url IS NOT NULL AND TRIM(image_url)<>''
AND LOWER(REPLACE(TRIM(image_license),'_',' ')) IN ('public domain','cc0','cc0 1.0','cc0 1.0 universal');
