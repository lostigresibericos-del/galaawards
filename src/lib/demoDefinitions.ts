import type { StageNominee } from '../types/gala';

export interface DemoCategorySeed {
  id: string;
  name: string;
  description: string;
  icon: string;
  revealEffect: string;
  totalVotes: number;
  hasOfficialTie: boolean;
  isUnanimous: boolean;
  nominees: StageNominee[];
  thirdPlace: StageNominee[];
  secondPlace: StageNominee[];
  winners: StageNominee[];
  winnerReasons: string[];
}

export const DEMO_GALA_NAME = 'Gala de Oro · Edición Amigos';

export const DEMO_ASSETS = {
  trophyEmblem: '/src/assets/images/gala_trophy_emblem_1796587361921.jpg',
  avatar1: '/src/assets/images/gala_avatar_1_1796587363075.jpg',
  avatar2: '/src/assets/images/gala_avatar_2_1796587363410.jpg',
};

export const DEMO_CATEGORY_SEEDS: DemoCategorySeed[] = [
  {
    id: 'demo-cat-1',
    name: 'El más gracioso',
    description:
      'Premio a quien convierte cualquier cena o viaje improvisado en un espectáculo de risas.',
    icon: 'sparkles',
    revealEffect: 'curtains',
    totalVotes: 24,
    hasOfficialTie: false,
    isUnanimous: false,
    // Orden mezclado intencionadamente para no revelar posiciones
    nominees: [
      { name: 'Sofía Méndez', photoUrl: '', votes: 2, percentage: 8.3, rank: 4, isTied: false },
      { name: 'Lucía Serrano', photoUrl: DEMO_ASSETS.avatar2, votes: 7, percentage: 29.2, rank: 2, isTied: false },
      { name: 'Marcos Vidal', photoUrl: DEMO_ASSETS.avatar1, votes: 11, percentage: 45.8, rank: 1, isTied: false },
      { name: 'Hugo Navarro', photoUrl: '', votes: 4, percentage: 16.7, rank: 3, isTied: false },
    ],
    thirdPlace: [
      { name: 'Hugo Navarro', photoUrl: '', votes: 4, percentage: 16.7, rank: 3, isTied: false },
    ],
    secondPlace: [
      { name: 'Lucía Serrano', photoUrl: DEMO_ASSETS.avatar2, votes: 7, percentage: 29.2, rank: 2, isTied: false },
    ],
    winners: [
      { name: 'Marcos Vidal', photoUrl: DEMO_ASSETS.avatar1, votes: 11, percentage: 45.8, rank: 1, isTied: false },
    ],
    winnerReasons: [
      'Es capaz de hacer que nos duela la tripa de reír hasta en la sala de espera del aeropuerto.',
      'Su imitación improvisada del camarero de la cena de verano ya es patrimonio del grupo.',
      'Tiene la respuesta perfecta en menos de medio segundo para cualquier situación.',
    ],
  },
  {
    id: 'demo-cat-2',
    name: 'Mejor outfit de gala',
    description:
      'Reconocimiento a la elegancia, presencia y estilismo digno de alfombra roja.',
    icon: 'crown',
    revealEffect: 'gold_flash',
    totalVotes: 24,
    hasOfficialTie: false,
    isUnanimous: false,
    nominees: [
      { name: 'Diego Cortés', photoUrl: '', votes: 2, percentage: 8.3, rank: 4, isTied: false },
      { name: 'Elena Ruiz', photoUrl: '', votes: 0, percentage: 0, rank: 5, isTied: false },
      { name: 'Sofía Méndez', photoUrl: '', votes: 6, percentage: 25.0, rank: 2, isTied: false },
      { name: 'Marcos Vidal', photoUrl: DEMO_ASSETS.avatar1, votes: 4, percentage: 16.7, rank: 3, isTied: false },
      { name: 'Lucía Serrano', photoUrl: DEMO_ASSETS.avatar2, votes: 12, percentage: 50.0, rank: 1, isTied: false },
      { name: 'Pablo Torres', photoUrl: '', votes: 0, percentage: 0, rank: 6, isTied: false },
    ],
    thirdPlace: [
      { name: 'Marcos Vidal', photoUrl: DEMO_ASSETS.avatar1, votes: 4, percentage: 16.7, rank: 3, isTied: false },
    ],
    secondPlace: [
      { name: 'Sofía Méndez', photoUrl: '', votes: 6, percentage: 25.0, rank: 2, isTied: false },
    ],
    winners: [
      { name: 'Lucía Serrano', photoUrl: DEMO_ASSETS.avatar2, votes: 12, percentage: 50.0, rank: 1, isTied: false },
    ],
    winnerReasons: [
      'Apareció como si acabara de bajar del festival de Cannes y dejó al resto en chándal.',
      'Combina cualquier detalle como una estilista profesional sin perder su toque personal.',
    ],
  },
  {
    id: 'demo-cat-3',
    name: 'Alma de la fiesta',
    description:
      'Sin su energía la noche no tendría banda sonora ni momentos épicos hasta el amanecer.',
    icon: 'music',
    revealEffect: 'flip_cards',
    totalVotes: 24,
    hasOfficialTie: false,
    isUnanimous: true,
    nominees: [
      { name: 'Hugo Navarro', photoUrl: '', votes: 0, percentage: 0, rank: 2, isTied: false },
      { name: 'Lucía Serrano', photoUrl: DEMO_ASSETS.avatar2, votes: 0, percentage: 0, rank: 3, isTied: false },
      { name: 'Diego Cortés', photoUrl: '', votes: 24, percentage: 100.0, rank: 1, isTied: false },
      { name: 'Sofía Méndez', photoUrl: '', votes: 0, percentage: 0, rank: 4, isTied: false },
      { name: 'Marcos Vidal', photoUrl: DEMO_ASSETS.avatar1, votes: 0, percentage: 0, rank: 5, isTied: false },
    ],
    thirdPlace: [],
    secondPlace: [],
    winners: [
      { name: 'Diego Cortés', photoUrl: '', votes: 24, percentage: 100.0, rank: 1, isTied: false },
    ],
    winnerReasons: [
      'Si él no dice que ya es hora de irse, nadie se mueve de la pista de baile.',
      'Convirtió una reunión tranquila de martes en el mejor cumpleaños del año.',
    ],
  },
  {
    id: 'demo-cat-4',
    name: 'Anécdota del año',
    description:
      'La historia que se repetirá en cada reunión del grupo durante los próximos diez años.',
    icon: 'film',
    revealEffect: 'cinema_zoom',
    totalVotes: 24,
    hasOfficialTie: true,
    isUnanimous: false,
    nominees: [
      { name: 'Hugo Navarro', photoUrl: '', votes: 6, percentage: 25.0, rank: 3, isTied: false },
      { name: 'Marcos Vidal', photoUrl: DEMO_ASSETS.avatar1, votes: 9, percentage: 37.5, rank: 1, isTied: true },
      { name: 'Lucía Serrano', photoUrl: DEMO_ASSETS.avatar2, votes: 9, percentage: 37.5, rank: 1, isTied: true },
    ],
    thirdPlace: [
      { name: 'Hugo Navarro', photoUrl: '', votes: 6, percentage: 25.0, rank: 3, isTied: false },
    ],
    secondPlace: [],
    winners: [
      { name: 'Marcos Vidal', photoUrl: DEMO_ASSETS.avatar1, votes: 9, percentage: 37.5, rank: 1, isTied: true },
      { name: 'Lucía Serrano', photoUrl: DEMO_ASSETS.avatar2, votes: 9, percentage: 37.5, rank: 1, isTied: true },
    ],
    winnerReasons: [
      'Coger el ferry equivocado y acabar en la otra isla cenando con desconocidos es historia pura.',
    ],
  },
];
