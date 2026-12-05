import type { ArtworkSummary, PreferenceItem, UserTasteResponse } from '../types/artchive';

export interface ArtTasteArchetype {
  emotionKey: string;
  title: string;
  description: string;
}

export interface ArtTasteProfileSummary {
  topColor: PreferenceItem | null;
  topEmotion: PreferenceItem | null;
  topStyle: PreferenceItem | null;
  archetype: ArtTasteArchetype | null;
  representativeArtwork: ArtworkSummary | null;
}

const EMOTION_ARCHETYPE_MAP: Record<string, ArtTasteArchetype> = {
  awe: {
    emotionKey: 'awe',
    title: '웅장한 세계를 탐험하는 감상가',
    description:
      '화면 너머로 펼쳐지는 거대한 풍경과 장엄한 빛의 대비 앞에서 오래 발걸음을 멈추는 감상가입니다. 일상의 크기를 넘어서는 압도적인 구도와 숭고한 분위기가 담긴 작품에서 깊은 울림을 느낍니다. 작은 세부를 따라가기보다 화폭 전체가 만들어내는 웅장한 기운을 온전히 마주하는 편입니다.',
  },
  contentment: {
    emotionKey: 'contentment',
    title: '그림 속 쉼을 발견하는 감상가',
    description:
      '고요한 실내의 햇살이나 잔잔한 풍경처럼 마음이 자연스럽게 놓이는 화면에 시선이 머무는 감상가입니다. 과장된 극적 연출보다는 균형 잡힌 구도와 온화한 색조 속에서 조용한 휴식을 발견합니다. 오래 곁에 두고 바라보아도 질리지 않는 평온한 작품과 깊은 인연을 맺습니다.',
  },
  excitement: {
    emotionKey: 'excitement',
    title: '강렬한 에너지를 수집하는 감상가',
    description:
      '생동감 넘치는 붓터치와 선명한 색의 대비가 만들어내는 역동적인 장면에 끌리는 감상가입니다. 정지된 화폭 안에서도 움직임과 긴장감이 살아 숨 쉬는 순간을 포착하며 감상의 밀도를 높입니다. 강렬한 시각적 리듬과 에너지가 전해지는 작품 앞에서 가장 선명한 감동을 느낍니다.',
  },
  amusement: {
    emotionKey: 'amusement',
    title: '일상 속 즐거움을 발견하는 감상가',
    description:
      '유쾌한 시선과 재치 있는 장면 구성, 다채로운 일상의 활기가 느껴지는 작품에 자연스레 미소 짓는 감상가입니다. 무겁고 엄숙한 서사보다 친근한 인물들의 표정이나 색채의 경쾌한 변주에서 예술의 즐거움을 찾습니다. 그림 속 작은 이야기와 생생한 생활의 온기를 발견하는 눈을 지니고 있습니다.',
  },
  sadness: {
    emotionKey: 'sadness',
    title: '깊은 여운을 간직하는 감상가',
    description:
      '화폭에 스민 쓸쓸한 빛과 침묵의 공기가 남기는 긴 여운을 소중히 간직하는 감상가입니다. 밝고 화려한 인상보다는 절제된 색감과 고독한 정서가 깃든 장면에서 오히려 깊은 위로를 얻습니다. 말로 다 설명되지 않는 감정의 결을 조용히 음미하며 작품을 오래 기억합니다.',
  },
  fear: {
    emotionKey: 'fear',
    title: '낯선 세계에 매료되는 탐험가',
    description:
      '익숙하고 안전한 시선을 벗어나 어둠과 미지의 기운이 감도는 낯선 화폭에 매료되는 탐험가입니다. 팽팽한 긴장감과 신비로운 그림자가 교차하는 장면 속에서 오히려 강렬한 미적 호기심을 느낍니다. 쉽게 읽히지 않는 수수께끼 같은 분위기와 대담한 명암의 깊이를 탐구합니다.',
  },
  disgust: {
    emotionKey: 'disgust',
    title: '익숙한 아름다움에 질문을 던지는 감상가',
    description:
      '관습적인 미의 기준을 그대로 따르기보다 낯설고 도발적인 표현 앞에서 멈춰 서서 질문을 던지는 감상가입니다. 거칠거나 불편하게 다가오는 질감과 파격적인 시선 속에서도 작가가 의도한 날카로운 문제의식을 읽어냅니다. 순수한 아름다움 너머에 자리한 현실의 이면을 마주하는 감상을 즐깁니다.',
  },
  beauty: {
    emotionKey: 'beauty',
    title: '아름다움의 순간을 수집하는 감상가',
    description:
      '조화로운 비례와 섬세한 빛의 결이 완성하는 순수한 아름다움의 순간을 수집하는 감상가입니다. 우아한 선율처럼 이어지는 색채의 흐름과 정교한 화면 구성에서 깊은 미적 충족감을 느낍니다. 시대가 달라져도 변치 않는 고전적 품격과 감각적인 완성도에 시선이 머뭅니다.',
  },
  'something else': {
    emotionKey: 'something else',
    title: '경계 없이 예술을 즐기는 자유로운 감상가',
    description:
      '하나의 정형화된 분위기나 감정의 틀에 얽매이지 않고 다층적인 해석이 열린 작품을 즐기는 감상가입니다. 명쾌하게 규정하기 어려운 모호한 정서와 복합적인 시각 언어 속에서 오히려 폭넓은 상상의 여지를 발견합니다. 사조와 주제의 경계를 자유롭게 넘나들며 자신만의 감상 기준을 넓혀 갑니다.',
  },
};

export function pickTopPreference(items: PreferenceItem[] | undefined | null): PreferenceItem | null {
  if (!Array.isArray(items) || items.length === 0) {
    return null;
  }

  let best: PreferenceItem | null = null;
  for (const item of items) {
    if (!item || typeof item.value !== 'string' || item.value.trim().length === 0) {
      continue;
    }
    if (typeof item.score !== 'number' || !Number.isFinite(item.score) || item.score <= 0) {
      continue;
    }

    if (!best) {
      best = item;
      continue;
    }

    if (item.score > best.score) {
      best = item;
    } else if (item.score === best.score) {
      const itemKey = item.value.trim().toLowerCase();
      const bestKey = best.value.trim().toLowerCase();
      if (itemKey < bestKey) {
        best = item;
      }
    }
  }

  return best;
}

export function resolveEmotionArchetype(topEmotion: PreferenceItem | null): ArtTasteArchetype | null {
  if (!topEmotion || typeof topEmotion.value !== 'string') {
    return null;
  }
  const normalized = topEmotion.value.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  return EMOTION_ARCHETYPE_MAP[normalized] ?? null;
}

export function buildArtTasteProfile(data: UserTasteResponse): ArtTasteProfileSummary {
  const topColor = pickTopPreference(data.colorPreferences);
  const topEmotion = pickTopPreference(data.emotionPreferences);
  const topStyle = pickTopPreference(data.stylePreferences);
  const archetype = resolveEmotionArchetype(topEmotion);
  const representativeArtwork =
    data.likedArtworks.find((aw) => aw.rightsVerified && Boolean(aw.imageUrl)) ?? null;

  return {
    topColor,
    topEmotion,
    topStyle,
    archetype,
    representativeArtwork,
  };
}
