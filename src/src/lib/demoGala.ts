import { getStyleTheme } from './api';
import { DEMO_ASSETS, DEMO_CATEGORY_SEEDS, DEMO_GALA_NAME } from './demoDefinitions';
import type {
  CeremonyStageData,
  GalaStyle,
  NarratorCategoryScript,
  NarratorVoiceId,
} from '../types/gala';

export function buildDemoCeremonyData(
  style: GalaStyle = 'oscar',
  scriptsByCatId?: Record<string, NarratorCategoryScript>,
  narratorVoice: NarratorVoiceId = 'male_charon'
): CeremonyStageData {
  const theme = getStyleTheme(style);

  return {
    gala: {
      id: 'demo-gala',
      name: DEMO_GALA_NAME,
      logoUrl: DEMO_ASSETS.trophyEmblem,
      style,
      primaryColor: theme.accent,
      secondaryColor: theme.bg,
      status: 'ceremony_ready',
      resultsUnlocked: true,
      publicResultsPublished: true,
      votingStart: '',
      votingEnd: '',
      allowSelfVote: false,
      oneVotePerCategory: true,
      nomineesCount: 6,
      inviteCode: 'DEMO-2026',
      introMusic: 'orchestral_grand',
      suspenseMusic: 'heartbeat_strings',
      victoryMusic: 'golden_fanfare',
      animDurationMs: 1600,
      revealStyle: 'varied',
      customPhrases: [
        'Y el siguiente premio es para...',
        'La emoción continúa',
        'Pero todavía queda lo mejor',
        'Y el ganador es...',
      ],
      ceremonySource: 'imported',
      hasImportedResults: true,
      revealedCategories: [],
      showReasonsInGala: true,
      narratorEnabled: true,
      narratorVoice,
      narratorMode: 'manual',
      narratorVolume: 0.92,
      musicVolume: 0.65,
      sfxVolume: 0.8,
      narratorSpeed: 1.0,
      paEffectEnabled: true,
      reverbLevel: 0.28,
      createdAt: '2026-12-06T00:00:00.000Z',
    },
    categories: DEMO_CATEGORY_SEEDS.map((seed) => ({
      ...seed,
      narratorScript: scriptsByCatId?.[seed.id],
    })),
  };
}
