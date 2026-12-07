let inMemoryBearerToken: string | null = null;

export function setInMemoryToken(token: string | null): void {
  inMemoryBearerToken = token;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'GalaAwardsSPA');
  if (inMemoryBearerToken) {
    headers.set('Authorization', `Bearer ${inMemoryBearerToken}`);
  }

  const response = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await response.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { error: text };
    }
  }

  if (!response.ok) {
    const errMsg =
      typeof parsed === 'object' && parsed !== null && 'error' in parsed
        ? String((parsed as { error: unknown }).error)
        : `Error ${response.status}`;
    throw new Error(errMsg);
  }

  return parsed as T;
}

export function getStyleTheme(style: 'oscar' | 'grammy' | 'red_carpet') {
  if (style === 'grammy') {
    return {
      label: 'Grammy · Moderno y luces',
      bg: '#080B12',
      surface: '#101522',
      accent: '#E2E8F0',
      highlight: '#D4AF37',
      glow: 'rgba(226, 232, 240, 0.14)',
    };
  }
  if (style === 'red_carpet') {
    return {
      label: 'Red Carpet · Alfombra roja',
      bg: '#0B0608',
      surface: '#170B10',
      accent: '#C81E32',
      highlight: '#D4AF37',
      glow: 'rgba(200, 30, 50, 0.2)',
    };
  }
  return {
    label: 'Oscar · Negro y dorado',
    bg: '#07080D',
    surface: '#11131C',
    accent: '#D4AF37',
    highlight: '#F3E5AB',
    glow: 'rgba(212, 175, 55, 0.16)',
  };
}

export async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for sandboxed iframes
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const GENERATED_ASSETS = {
  heroStage: '/src/assets/images/gala_hero_stage_1796587362818.jpg',
  trophyEmblem: '/src/assets/images/gala_trophy_emblem_1796587361921.jpg',
  redCarpet: '/src/assets/images/gala_red_carpet_1796587363149.jpg',
  avatar1: '/src/assets/images/gala_avatar_1_1796587363075.jpg',
  avatar2: '/src/assets/images/gala_avatar_2_1796587363410.jpg',
};
