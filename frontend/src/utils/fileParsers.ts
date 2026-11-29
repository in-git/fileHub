/**
 * RFC-4180 aware CSV parser & serializer
 */
export function parseCsv(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    const next = normalized[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  if (rows.length === 0) return [['Column 1', 'Column 2'], ['', '']];

  const maxCols = Math.max(...rows.map((r) => r.length), 1);
  return rows.map((r) => {
    const padded = [...r];
    while (padded.length < maxCols) padded.push('');
    return padded;
  });
}

export function serializeCsv(rows: string[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const val = String(cell ?? '');
          if (val.includes(',') || val.includes('"') || val.includes('\n')) {
            return `"${val.replace(/"/g, '""')}"`;
          }
          return val;
        })
        .join(',')
    )
    .join('\n');
}

/**
 * Generates a playable, pleasant ambient chord WAV Data URL in pure TypeScript
 * so the sample audio file in Media works offline without external URLs.
 */
export function createAmbientChordWavDataUrl(durationSec = 6): string {
  const sampleRate = 22050;
  const numSamples = sampleRate * durationSec;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  // Warm Cmaj9 chime notes
  const freqs = [261.63, 329.63, 392.0, 493.88, 587.33];
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const envelope =
      Math.min(1, t / 0.25) * Math.max(0, 1 - Math.max(0, t - (durationSec - 1.2)) / 1.2);
    let sample = 0;
    for (let f = 0; f < freqs.length; f++) {
      const noteStart = f * 0.45;
      if (t >= noteStart) {
        const localT = t - noteStart;
        const decay = Math.exp(-localT * 0.55);
        sample += Math.sin(2 * Math.PI * freqs[f] * localT) * decay * 0.16;
      }
    }
    const clamped = Math.max(-1, Math.min(1, sample * envelope));
    view.setInt16(44 + i * 2, clamped * 0x7fff, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/**
 * Generates a short playable WebM/Canvas-less or clean PDF text summary descriptor
 */
export function buildSamplePdfPreviewData(title: string, sections: Array<{ heading: string; body: string }>) {
  return JSON.stringify({ title, sections }, null, 2);
}
