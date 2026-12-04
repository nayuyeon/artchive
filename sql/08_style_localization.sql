-- Korean display labels for the 24 existing style categories.
-- Run after art_style rows have been loaded. Re-running the UPDATE is safe.
-- Existing pre-localization schema ONLY (skip if column exists):
-- ALTER TABLE artchive.art_style ADD COLUMN style_name_kr VARCHAR(100);
-- New installations already include the column in 01_schema.sql.
USE artchive;
UPDATE art_style
SET style_name_kr = CASE style_name
    WHEN 'Abstract_Expressionism' THEN '추상표현주의'
    WHEN 'Action_painting' THEN '액션 페인팅'
    WHEN 'Analytical_Cubism' THEN '분석적 입체주의'
    WHEN 'Art_Nouveau_Modern' THEN '아르누보'
    WHEN 'Baroque' THEN '바로크'
    WHEN 'Color_Field_Painting' THEN '색면 회화'
    WHEN 'Cubism' THEN '입체주의'
    WHEN 'Early_Renaissance' THEN '초기 르네상스'
    WHEN 'Expressionism' THEN '표현주의'
    WHEN 'Fauvism' THEN '야수주의'
    WHEN 'High_Renaissance' THEN '전성기 르네상스'
    WHEN 'Impressionism' THEN '인상주의'
    WHEN 'Mannerism_Late_Renaissance' THEN '매너리즘·후기 르네상스'
    WHEN 'Minimalism' THEN '미니멀리즘'
    WHEN 'Naive_Art_Primitivism' THEN '소박파·원시주의'
    WHEN 'Northern_Renaissance' THEN '북유럽 르네상스'
    WHEN 'Pointillism' THEN '점묘주의'
    WHEN 'Pop_Art' THEN '팝아트'
    WHEN 'Post_Impressionism' THEN '후기 인상주의'
    WHEN 'Realism' THEN '사실주의'
    WHEN 'Rococo' THEN '로코코'
    WHEN 'Romanticism' THEN '낭만주의'
    WHEN 'Symbolism' THEN '상징주의'
    WHEN 'Synthetic_Cubism' THEN '종합적 입체주의'
    ELSE style_name_kr
END
WHERE style_name IN (
    'Abstract_Expressionism',
    'Action_painting',
    'Analytical_Cubism',
    'Art_Nouveau_Modern',
    'Baroque',
    'Color_Field_Painting',
    'Cubism',
    'Early_Renaissance',
    'Expressionism',
    'Fauvism',
    'High_Renaissance',
    'Impressionism',
    'Mannerism_Late_Renaissance',
    'Minimalism',
    'Naive_Art_Primitivism',
    'Northern_Renaissance',
    'Pointillism',
    'Pop_Art',
    'Post_Impressionism',
    'Realism',
    'Rococo',
    'Romanticism',
    'Symbolism',
    'Synthetic_Cubism'
);

SELECT style_id,style_name,style_name_kr FROM art_style ORDER BY style_id;
