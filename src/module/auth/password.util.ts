import * as bcrypt from 'bcryptjs';
import { randomBytes, timingSafeEqual } from 'crypto';

const SALT_ROUNDS = 10;

/**
 * Bcrypt hashlar doim `$2a$` / `$2b$` / `$2y$` bilan boshlanadi.
 * Bazadagi eski ochiq matnli parollarni shu orqali ajratamiz.
 */
export function isHashed(stored: string): boolean {
  return typeof stored === 'string' && /^\$2[aby]\$\d{2}\$/.test(stored);
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

/**
 * Parolni tekshiradi.
 *
 * Bazada hali hash qilinmagan (legacy, ochiq matnli) parollar bo'lgani uchun
 * ikkala holatni ham qo'llab-quvvatlaydi — shunda deploy paytida hech kim
 * tizimdan chiqib qolmaydi. `needsRehash` true bo'lsa, chaqiruvchi tomon
 * parolni hashga ko'chirib qo'yadi.
 */
export async function verifyPassword(
  plain: string,
  stored: string,
): Promise<{ ok: boolean; needsRehash: boolean }> {
  if (!stored) return { ok: false, needsRehash: false };

  if (isHashed(stored)) {
    return { ok: await bcrypt.compare(plain, stored), needsRehash: false };
  }

  // Legacy ochiq matnli parol — uzunlik farqini oshkor qilmaslik uchun
  // doimiy vaqtda solishtiramiz.
  const a = Buffer.from(plain);
  const b = Buffer.from(stored);
  const ok = a.length === b.length && timingSafeEqual(a, b);
  return { ok, needsRehash: ok };
}

const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Kuchli tasodifiy parol. Chalkashtiradigan belgilar (0/O, 1/l/I) chiqarib
 * tashlangan — operatorlarga og'zaki/qog'ozda uzatish uchun qulay bo'lsin.
 */
export function generatePassword(length = 14): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}
