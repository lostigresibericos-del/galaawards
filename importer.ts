import ExcelJS from 'exceljs';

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

export interface ImportParseResponse {
  categories: ImportedCategoryResult[];
  warnings: string[];
  errors: string[];
  detectedFormat: 'long_table' | 'matrix';
}

function sanitizeCellText(val: unknown): string {
  if (val === null || val === undefined) return '';
  let text = '';
  if (typeof val === 'object' && val !== null) {
    if ('text' in val && typeof (val as { text: unknown }).text === 'string') {
      text = (val as { text: string }).text;
    } else if ('result' in val) {
      text = String((val as { result: unknown }).result ?? '');
    } else {
      text = String(val);
    }
  } else {
    text = String(val);
  }
  text = text.trim();
  // Strip spreadsheet formula prefixes if someone uploaded untrusted formulas
  if (/^[=+\-@]/.test(text) && isNaN(Number(text))) {
    text = text.replace(/^[=+\-@]+/, '').trim();
  }
  return text.slice(0, 140);
}

function parseVotesValue(val: unknown): number | null {
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val < 0) return null;
    return Math.round(val);
  }
  const str = sanitizeCellText(val).replace(/\s+/g, '');
  if (!str) return null;
  if (!/^\d+$/.test(str)) return null;
  const parsed = Number.parseInt(str, 10);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000000) return null;
  return parsed;
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

function parseCsvTextToRows(csvText: string): unknown[][] {
  const clean = csvText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = clean.split('\n').filter((l) => l.trim().length > 0).slice(0, 500);
  if (lines.length === 0) return [];
  const firstLine = lines[0];
  const semicolonCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  let delimiter = ',';
  if (tabCount > commaCount && tabCount > semicolonCount) delimiter = '\t';
  else if (semicolonCount > commaCount) delimiter = ';';

  return lines.map((line) => parseCsvLine(line, delimiter).slice(0, 50));
}

export function computeCategoryStandings(
  rawRows: { categoryName: string; participantName: string; votes: number }[]
): ImportedCategoryResult[] {
  const map = new Map<string, Map<string, number>>();
  for (const row of rawRows) {
    const cat = row.categoryName.trim();
    const part = row.participantName.trim();
    if (!cat || !part) continue;
    if (!map.has(cat)) map.set(cat, new Map());
    const pMap = map.get(cat)!;
    pMap.set(part, (pMap.get(part) || 0) + row.votes);
  }

  const results: ImportedCategoryResult[] = [];
  for (const [categoryName, pMap] of map.entries()) {
    const list = Array.from(pMap.entries()).map(([participantName, votes]) => ({
      participantName,
      votes,
    }));
    list.sort((a, b) => b.votes - a.votes || a.participantName.localeCompare(b.participantName, 'es'));

    const totalVotes = list.reduce((acc, item) => acc + item.votes, 0);
    const voteCounts = new Map<number, number>();
    for (const item of list) {
      voteCounts.set(item.votes, (voteCounts.get(item.votes) || 0) + 1);
    }

    let currentRank = 1;
    const entries: ImportedParticipantResult[] = list.map((item, idx) => {
      if (idx > 0 && item.votes < list[idx - 1].votes) {
        currentRank = idx + 1;
      }
      const percentage = totalVotes > 0 ? Math.round((item.votes / totalVotes) * 1000) / 10 : 0;
      const isTied = (voteCounts.get(item.votes) || 0) > 1 && item.votes > 0;
      return {
        participantName: item.participantName,
        votes: item.votes,
        percentage,
        rank: currentRank,
        isTied,
      };
    });

    const topVotes = entries[0]?.votes ?? 0;
    const tiedWinners =
      topVotes > 0 ? entries.filter((e) => e.votes === topVotes).map((e) => e.participantName) : [];
    const hasTopTie = tiedWinners.length > 1;

    results.push({
      categoryName,
      totalVotes,
      entries,
      hasTopTie,
      tiedWinners,
      tieMode: 'official_tie',
    });
  }

  return results;
}

export async function parseSpreadsheetBuffer(
  fileBuffer: Buffer,
  fileName: string
): Promise<ImportParseResponse> {
  const warnings: string[] = [];
  const errors: string[] = [];
  const ext = fileName.toLowerCase().split('.').pop() || '';

  let grid: unknown[][] = [];

  if (ext === 'csv' || ext === 'txt') {
    grid = parseCsvTextToRows(fileBuffer.toString('utf8'));
  } else if (ext === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(fileBuffer as unknown as ArrayBuffer);
    const worksheet = workbook.worksheets[0];
    if (!worksheet) {
      return {
        categories: [],
        warnings: [],
        errors: ['El archivo Excel no contiene hojas visibles.'],
        detectedFormat: 'long_table',
      };
    }
    const maxRows = Math.min(worksheet.rowCount, 500);
    for (let r = 1; r <= maxRows; r++) {
      const row = worksheet.getRow(r);
      const values: unknown[] = [];
      const colLimit = Math.min(row.cellCount || 30, 50);
      for (let c = 1; c <= colLimit; c++) {
        values.push(row.getCell(c).value);
      }
      if (values.some((v) => v !== null && v !== undefined && String(v).trim() !== '')) {
        grid.push(values);
      }
    }
  } else {
    return {
      categories: [],
      warnings: [],
      errors: ['Formato no compatible. Sube un archivo .CSV o .XLSX.'],
      detectedFormat: 'long_table',
    };
  }

  if (grid.length < 2) {
    return {
      categories: [],
      warnings: [],
      errors: ['El archivo debe incluir una fila de encabezados y al menos una fila de datos.'],
      detectedFormat: 'long_table',
    };
  }

  const headers = grid[0].map((h) => sanitizeCellText(h).toLowerCase());

  const catIdx = headers.findIndex((h) =>
    ['categoria', 'categoría', 'category', 'premio', 'award'].includes(h)
  );
  const partIdx = headers.findIndex((h) =>
    ['participante', 'nominado', 'nombre', 'participant', 'nominee', 'persona', 'amigo'].includes(h)
  );
  const voteIdx = headers.findIndex((h) =>
    ['votos', 'votes', 'puntuacion', 'puntuación', 'total', 'puntos'].includes(h)
  );

  const rawRows: { categoryName: string; participantName: string; votes: number }[] = [];

  if (catIdx !== -1 && partIdx !== -1 && voteIdx !== -1) {
    // Format A: Long table (Categoría | Participante | Votos)
    for (let r = 1; r < grid.length; r++) {
      const row = grid[r];
      const categoryName = sanitizeCellText(row[catIdx]);
      const participantName = sanitizeCellText(row[partIdx]);
      const votes = parseVotesValue(row[voteIdx]);

      if (!categoryName && !participantName) continue;
      if (!categoryName || !participantName) {
        warnings.push(`Fila ${r + 1}: falta la categoría o el nombre del participante.`);
        continue;
      }
      if (votes === null) {
        warnings.push(`Fila ${r + 1} (${categoryName} - ${participantName}): número de votos inválido.`);
        continue;
      }
      rawRows.push({ categoryName, participantName, votes });
    }

    const categories = computeCategoryStandings(rawRows);
    if (categories.length === 0) {
      errors.push('No se encontraron filas válidas con categoría, participante y votos.');
    }
    return { categories, warnings, errors, detectedFormat: 'long_table' };
  }

  // Format B: Matrix (First column = Categoría / Participante, columns = Participants or Categories)
  const colHeaders = grid[0].map((h) => sanitizeCellText(h));
  if (colHeaders.length >= 2) {
    for (let r = 1; r < grid.length; r++) {
      const row = grid[r];
      const rowLabel = sanitizeCellText(row[0]);
      if (!rowLabel) continue;
      for (let c = 1; c < colHeaders.length; c++) {
        const colLabel = colHeaders[c];
        if (!colLabel) continue;
        const cellRaw = row[c];
        if (cellRaw === null || cellRaw === undefined || sanitizeCellText(cellRaw) === '') continue;
        const votes = parseVotesValue(cellRaw);
        if (votes === null) {
          warnings.push(`Celda (${rowLabel}, ${colLabel}): valor de votos no válido.`);
          continue;
        }
        rawRows.push({
          categoryName: rowLabel,
          participantName: colLabel,
          votes,
        });
      }
    }
    const categories = computeCategoryStandings(rawRows);
    if (categories.length === 0) {
      errors.push(
        'No se pudo interpretar la estructura del archivo. Usa columnas "Categoría", "Participante" y "Votos" o una tabla matriz.'
      );
    }
    return { categories, warnings, errors, detectedFormat: 'matrix' };
  }

  return {
    categories: [],
    warnings,
    errors: ['Encabezados no reconocidos. Incluye las columnas "Categoría", "Participante" y "Votos".'],
    detectedFormat: 'long_table',
  };
}
