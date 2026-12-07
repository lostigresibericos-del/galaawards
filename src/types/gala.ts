export type GalaStyle = 'oscar' | 'grammy' | 'red_carpet';

export type GalaStatus =
  | 'draft'
  | 'voting_open'
  | 'voting_closed'
  | 'ceremony_ready'
  | 'completed';

export type RevealEffect =
  | 'auto'
  | 'curtains'
  | 'gold_flash'
  | 'flip_cards'
  | 'cinema_zoom'
  | 'stage_lights'
  | 'countdown';

export type AppSection =
  | 'inicio'
  | 'organizar'
  | 'categorias'
  | 'participantes'
  | 'votaciones'
  | 'importar'
  | 'generar'
  | 'proyeccion'
  | 'historial';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  photoUrl?: string;
  role: 'admin' | 'participant';
}

export interface GalaMembership {
  gala_id: string;
  participant_id: string | null;
  gala_name: string;
  gala_status: GalaStatus;
  invite_code: string;
}

export type NarratorVoiceId = 'male_charon' | 'male_fenrir' | 'female_kore' | 'female_zephyr';
export type NarratorMode = 'manual' | 'auto';

export interface GalaSummary {
  id: string;
  name: string;
  logoUrl: string;
  style: GalaStyle;
  primaryColor: string;
  secondaryColor: string;
  status: GalaStatus;
  resultsUnlocked: boolean;
  publicResultsPublished: boolean;
  votingStart: string;
  votingEnd: string;
  allowSelfVote: boolean;
  oneVotePerCategory: boolean;
  nomineesCount: number;
  inviteCode: string;
  introMusic: string;
  suspenseMusic: string;
  victoryMusic: string;
  animDurationMs: number;
  revealStyle: string;
  customPhrases: string[];
  ceremonySource: 'votes' | 'imported';
  hasImportedResults: boolean;
  revealedCategories: string[];
  showReasonsInGala: boolean;
  narratorEnabled: boolean;
  narratorVoice: NarratorVoiceId;
  narratorMode: NarratorMode;
  narratorVolume: number;
  musicVolume: number;
  sfxVolume: number;
  narratorSpeed: number;
  paEffectEnabled: boolean;
  reverbLevel: number;
  createdAt: string;
  categoryCount?: number;
  participantCount?: number;
  totalVotesCount?: number;
}

export interface CategoryItem {
  id: string;
  galaId: string;
  name: string;
  description: string;
  icon: string;
  sortOrder: number;
  active: boolean;
  allowReasons: boolean;
  revealEffect: RevealEffect;
  voteCountOnly: number;
  nomineeIds: string[];
}

export interface ParticipantItem {
  id: string;
  galaId: string;
  name: string;
  photoUrl: string;
  bio: string;
  inviteCode: string;
  isRegistered: boolean;
}

export interface BlindStats {
  uniqueVoters: number;
  totalBallots: number;
  registeredParticipants: number;
}

export interface ImportedParticipantResult {
  participantName: string;
  votes: number;
  percentage: number;
  rank: number;
  isTied: boolean;
}

export interface ImportedCategoryResult {
  categoryName: string;
  totalVotes: number;
  entries: ImportedParticipantResult[];
  hasTopTie: boolean;
  tiedWinners: string[];
  tieMode: 'official_tie' | 'manual_winner';
  manualWinnerName?: string;
}

export interface GalaDetailResponse {
  gala: GalaSummary;
  categories: CategoryItem[];
  participants: ParticipantItem[];
  blindStats: BlindStats;
  importedResults: ImportedCategoryResult[] | null;
}

export interface VotingBoothData {
  gala: {
    id: string;
    name: string;
    logoUrl: string;
    style: GalaStyle;
    primaryColor: string;
    secondaryColor: string;
    status: GalaStatus;
    votingStart: string;
    votingEnd: string;
    allowSelfVote: boolean;
    oneVotePerCategory: boolean;
    nomineesCount: number;
  };
  categories: {
    id: string;
    name: string;
    description: string;
    icon: string;
    allowReasons: boolean;
    nomineeIds: string[];
  }[];
  participants: {
    id: string;
    name: string;
    photoUrl: string;
    bio: string;
    isSelf: boolean;
  }[];
  votedCategoryIds: string[];
}

export interface StageNominee {
  name: string;
  photoUrl: string;
  votes: number;
  percentage: number;
  rank: number;
  isTied: boolean;
}

export interface NarratorAudioClip {
  clipKey: string;
  categoryId: string;
  phase: 'intro' | 'nominees_lead' | 'nominee' | 'nominees_outro' | 'suspense' | 'winner' | 'reasons' | 'closing';
  nomineeIndex: number;
  text: string;
  voiceId: NarratorVoiceId;
  audioUrl: string;
  status: 'pending' | 'ready' | 'error';
  errorMessage?: string;
  isStale?: boolean;
}

export interface NarratorCategoryScript {
  categoryId: string;
  categoryName: string;
  introText: string;
  nomineesLeadText: string;
  nomineeLines: { name: string; text: string }[];
  nomineesOutroText: string;
  suspenseText: string;
  winnerText: string;
  reasonsText: string;
  closingText: string;
  manuallyEdited: boolean;
  isOutdated: boolean;
  resultsLocked: boolean;
  clips: NarratorAudioClip[];
}

export interface NarratorBundleResponse {
  galaId: string;
  voiceId: NarratorVoiceId;
  canRevealWinners: boolean;
  scripts: NarratorCategoryScript[];
  summary: {
    totalClips: number;
    readyClips: number;
    errorClips: number;
    pendingClips: number;
  };
}

export interface StageCategory {
  id: string;
  name: string;
  description: string;
  icon: string;
  revealEffect: string;
  totalVotes: number;
  nominees: StageNominee[];
  thirdPlace: StageNominee[];
  secondPlace: StageNominee[];
  winners: StageNominee[];
  hasOfficialTie: boolean;
  isUnanimous: boolean;
  winnerReasons: string[];
  narratorScript?: NarratorCategoryScript;
}

export interface CeremonyStageData {
  gala: GalaSummary;
  categories: StageCategory[];
}

export interface GalaHistorySummary {
  gala: GalaSummary;
  winnersByCategory: {
    categoryName: string;
    totalVotes: number;
    winners: {
      name: string;
      photoUrl: string;
      votes: number;
      percentage: number;
    }[];
  }[];
  sealedCount: number;
}

export interface PrivateCategoryReasons {
  categoryId: string;
  categoryName: string;
  nominees: {
    nomineeName: string;
    reasons: string[];
  }[];
}
