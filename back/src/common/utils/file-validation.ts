import { randomUUID } from 'node:crypto';
import { AppException } from '../errors/app.exception';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

type Kind = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
const EXT: Record<Kind, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/** Détecte le vrai type à partir des premiers octets (on ne fait pas confiance au mimetype envoyé). */
export function sniffMime(buf: Buffer): Kind | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP')
    return 'image/webp';
  if (buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

export interface UploadedFileLike {
  buffer: Buffer;
  size: number;
}

/** Valide un fichier uploadé et renvoie son type + un nom de fichier aléatoire. */
export function validateUpload(file: UploadedFileLike | undefined, allowed: readonly Kind[]): { mime: Kind; fileName: string } {
  if (!file || !file.buffer?.length) throw new AppException('INVALID_FILE', 'Aucun fichier reçu.');
  if (file.size > MAX_UPLOAD_BYTES) throw new AppException('INVALID_FILE', 'Fichier trop lourd (5 Mo max).');
  const mime = sniffMime(file.buffer);
  if (!mime || !allowed.includes(mime)) throw new AppException('INVALID_FILE');
  return { mime, fileName: `${randomUUID()}.${EXT[mime]}` };
}
