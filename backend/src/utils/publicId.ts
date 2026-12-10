import { randomBytes } from 'node:crypto';

const PUBLIC_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generatePublicId(isTaken: (publicId: string) => boolean): string {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const bytes = randomBytes(8);
    let publicId = '';
    for (const byte of bytes) {
      publicId += PUBLIC_ID_ALPHABET[byte % PUBLIC_ID_ALPHABET.length];
    }
    if (!isTaken(publicId)) return publicId;
  }
  throw new Error('Could not generate a unique public user ID.');
}
