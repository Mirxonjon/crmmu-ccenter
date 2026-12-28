import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { CreateUserDto } from './dto/create_user.dto';
import { UsersEntity } from 'src/entities/users.entity';
import { SingInUserDto } from './dto/sign_in-user.dto';
// import { ControlUsersEntity } from 'src/entities/control_users.entity';
import { UpdateControlUserDto } from './dto/update-conrolUser.dto';
import { CreateControlUserDto } from './dto/create_controlUser.dto';
import { ILike, In } from 'typeorm';
import {
  generatePassword,
  hashPassword,
  isHashed,
  verifyPassword,
} from './password.util';

/**
 * Tashqariga chiqariladigan ustunlar. `password` bu ro'yxatda YO'Q va
 * hech qachon bo'lmasligi kerak.
 */
const PUBLIC_USER_FIELDS: (keyof UsersEntity)[] = [
  'id',
  'full_name',
  'operator_number',
  'username',
  'role',
  'create_data',
];

/**
 * Hujumchi qoldirgan akkauntlarni aniqlash qoidalari.
 *
 * DIQQAT: apostrof (`'`) bo'yicha tekshirilmaydi — o'zbekcha ismlarda
 * (`Eshmat o'g'li`) u normal holat, aks holda real xodimlar shubhali
 * deb belgilanib ketardi.
 */
const SUSPICIOUS_RULES: { name: string; pattern: RegExp }[] = [
  { name: 'sql:select', pattern: /\bselect\b[\s\S]*\(|\(\s*select\b/i },
  { name: 'sql:sleep', pattern: /\b(pg_sleep|sleep\s*\(|benchmark\s*\()/i },
  { name: 'sql:waitfor', pattern: /waitfor\s+delay/i },
  { name: 'sql:dbms_pipe', pattern: /dbms_pipe/i },
  { name: 'sql:union', pattern: /\bunion\b[\s\S]*\bselect\b/i },
  { name: 'sql:xor', pattern: /\bxor\b/i },
  { name: 'sql:sysdate', pattern: /\b(sysdate|from\s+dual)\b/i },
  { name: 'sql:chr', pattern: /\bchr\s*\(/i },
  { name: 'sql:comment', pattern: /--\s|#$|\/\*/ },
  { name: 'sql:tautology', pattern: /\b(or|and)\b\s*[\d'"(]+\s*[*=<>]/i },
  { name: 'sql:ddl', pattern: /\b(drop|truncate|insert\s+into|delete\s+from)\b/i },
  { name: 'sql:sysvar', pattern: /@@/ },
  { name: 'sql:timefn', pattern: /\bif\s*\(\s*now\s*\(\s*\)/i },
  { name: 'encoded', pattern: /%2[0-9a-f]|%3[0-9a-f]/i },
  { name: 'xss', pattern: /<\s*(script|img|svg|iframe)\b|javascript:/i },
  { name: 'path-traversal', pattern: /\.\.[\\/]/ },
  { name: 'broken-encoding', pattern: /�/ },
  { name: 'backslash-escape', pattern: /\\{2,}|\\"/ },
];

const KNOWN_ROLES = ['operator', 'admin'];

@Injectable()
export class AuthServise {
  constructor(private readonly jwtServise: JwtService) {}

  async createUser(createUser: CreateUserDto) {
    const findUser = await UsersEntity.findOne({
      where: {
        username: createUser.username,
      },
    }).catch(() => {
      throw new HttpException('Bad Request ', HttpStatus.BAD_REQUEST);
    });

    if (findUser) {
      throw new HttpException('username alredy registered', HttpStatus.FOUND);
    }

    const addedUser = await UsersEntity.createQueryBuilder()
      .insert()
      .into(UsersEntity)
      .values({
        full_name: createUser.full_name,
        operator_number: createUser.operator_number,
        username: createUser.username,
        password: await hashPassword(createUser.password),
        role: createUser.role,
      })
      .returning(['id', 'role'])
      .execute()
      .catch(() => {
        throw new HttpException('Bad Request ', HttpStatus.BAD_REQUEST);
      });

    const created = addedUser.raw.at(-1);

    return {
      message: 'You have successfully registered',
      role: created.role,
      token: this.sign(created.id, created.role),
    };
  }

  async signIn(signInDto: SingInUserDto) {
    // Bir xil username bilan bir nechta yozuv bo'lishi mumkin (bazada unique
    // cheklov yo'q), shuning uchun hammasini tekshiramiz.
    const candidates = await UsersEntity.find({
      where: { username: signInDto.username },
    }).catch(() => {
      throw new HttpException('Bad Request ', HttpStatus.BAD_REQUEST);
    });

    for (const user of candidates) {
      const { ok, needsRehash } = await verifyPassword(
        signInDto.password,
        user.password,
      );
      if (!ok) continue;

      // Eski ochiq matnli parol edi — endi hashga ko'chiramiz.
      if (needsRehash) {
        await UsersEntity.update(user.id, {
          password: await hashPassword(signInDto.password),
        }).catch(() => undefined);
      }

      return {
        message: 'successfully sing In',
        role: user.role,
        token: this.sign(user.id, user.role),
      };
    }

    throw new HttpException('Not found', HttpStatus.NOT_FOUND);
  }

  async findOne(id: string) {
    const finduser = await UsersEntity.findOne({
      where: {
        id: id,
      },
      select: PUBLIC_USER_FIELDS,
    }).catch(() => {
      throw new HttpException('Bad Request ', HttpStatus.BAD_REQUEST);
    });
    if (!finduser) {
      throw new HttpException('user not fount', HttpStatus.NOT_FOUND);
    }

    return finduser;
  }

  /**
   * Login sahifasidagi ro'yxat uchun eng minimal ma'lumot:
   * parol ham, rol ham, yaratilgan sana ham qaytarilmaydi.
   */
  async getLoginList() {
    const users = await UsersEntity.find({
      select: ['id', 'full_name', 'username'],
      order: { full_name: 'asc' },
    }).catch(() => {
      throw new HttpException('Bad Request ', HttpStatus.BAD_REQUEST);
    });

    return users;
  }

  async getAllControlUsers(
    username: string,
    role: string,
    pageNumber = 1,
    pageSize = 10,
  ) {
    // `+page` NaN bo'lib qolsa butun so'rov 500 qaytarardi.
    const page = Number.isFinite(pageNumber) && pageNumber > 0 ? pageNumber : 1;
    const limit =
      Number.isFinite(pageSize) && pageSize > 0 ? Math.min(pageSize, 100) : 10;
    const offset = (page - 1) * limit;

    const where =
      !username || username == 'null'
        ? { role: role == 'null' || !role ? null : role }
        : [
            {
              username: ILike(`%${username}%`),
              role: role == 'null' || !role ? null : role,
            },
            {
              full_name: ILike(`%${username}%`),
              role: role == 'null' || !role ? null : role,
            },
          ];

    const [results, total] = await UsersEntity.findAndCount({
      where: where as any,
      select: PUBLIC_USER_FIELDS,
      order: {
        create_data: 'desc',
      },
      skip: offset,
      take: limit,
    }).catch(() => {
      throw new HttpException('Bad Request ', HttpStatus.BAD_REQUEST);
    });

    return {
      results,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        pageSize: limit,
        totalItems: total,
      },
    };
  }

  async createControlUser(body: CreateControlUserDto) {
    const findControlUser = await UsersEntity.findOne({
      where: {
        username: body.username.toLowerCase(),
      },
    }).catch(() => {
      throw new HttpException('Bad Request ', HttpStatus.BAD_REQUEST);
    });

    if (findControlUser) {
      throw new HttpException('username alredy exist', HttpStatus.FOUND);
    }

    await UsersEntity.createQueryBuilder()
      .insert()
      .into(UsersEntity)
      .values({
        username: body.username.trim().toLowerCase(),
        password: await hashPassword(body.password.trim()),
        role: body.role.toLowerCase(),
      })
      .execute()
      .catch(() => {
        throw new HttpException('Bad Request ', HttpStatus.BAD_REQUEST);
      });
  }

  async updateControlUser(id: string, body: UpdateControlUserDto) {
    const findControlUser = await UsersEntity.findOne({
      where: { id },
    });

    if (!findControlUser) {
      throw new HttpException('Control USER not found', HttpStatus.NOT_FOUND);
    }

    // Avval `body.username.trim()` to'g'ridan-to'g'ri chaqirilardi va maydon
    // yuborilmasa butun so'rov qulardi.
    const nextUsername = body.username?.trim().toLowerCase();
    const nextPassword = body.password?.trim();

    return UsersEntity.update(id, {
      full_name: body.full_name || findControlUser.full_name,
      operator_number: body.operator_number || findControlUser.operator_number,
      username: nextUsername || findControlUser.username,
      password: nextPassword
        ? await hashPassword(nextPassword)
        : findControlUser.password,
      role: body.role || findControlUser.role,
    });
  }

  async deleteControlUser(id: string) {
    const findControlUser = await UsersEntity.findOne({
      where: { id },
    }).catch(() => {
      throw new HttpException('Bad request', HttpStatus.BAD_REQUEST);
    });

    if (!findControlUser) {
      throw new HttpException('Control user not found', HttpStatus.NOT_FOUND);
    }

    await UsersEntity.delete({ id });
  }

  // ---------------------------------------------------------------------
  // Maintenance: faqat `.env` dagi MAINTENANCE_TOKEN bilan chaqiriladi
  // ---------------------------------------------------------------------

  private inspect(user: UsersEntity) {
    const haystack = [user.username, user.full_name, user.operator_number]
      .filter(Boolean)
      .join('  ');

    const reasons = SUSPICIOUS_RULES.filter((rule) =>
      rule.pattern.test(haystack),
    ).map((rule) => rule.name);

    if (user.role && !KNOWN_ROLES.includes(user.role)) {
      reasons.push('unknown-role');
    }

    return reasons;
  }

  /**
   * Shubhali akkauntlar ro'yxati. HECH NARSANI O'CHIRMAYDI —
   * faqat ko'rib chiqish uchun hisobot qaytaradi.
   */
  async listSuspiciousUsers() {
    const users = await UsersEntity.find({
      select: [...PUBLIC_USER_FIELDS],
      order: { create_data: 'desc' },
    });

    const suspicious: any[] = [];
    const clean: any[] = [];

    for (const user of users) {
      const reasons = this.inspect(user);
      const row = {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        operator_number: user.operator_number,
        role: user.role,
        created_at: user.create_data,
      };
      if (reasons.length) suspicious.push({ ...row, reasons });
      else clean.push(row);
    }

    return {
      totals: {
        all: users.length,
        suspicious: suspicious.length,
        clean: clean.length,
      },
      suspicious,
      clean,
    };
  }

  /**
   * Berilgan ID'lar bo'yicha akkauntlarni o'chiradi.
   * Arizasi yoki tarixi bor akkaunt o'chirilmaydi (FK) — u `skipped` ga tushadi.
   */
  async deleteUsersByIds(ids: string[]) {
    if (!Array.isArray(ids) || ids.length === 0) {
      throw new HttpException('ids is required', HttpStatus.BAD_REQUEST);
    }

    const deleted: string[] = [];
    const skipped: { id: string; reason: string }[] = [];

    for (const id of ids) {
      const user = await UsersEntity.findOne({ where: { id } }).catch(
        () => null,
      );
      if (!user) {
        skipped.push({ id, reason: 'not found' });
        continue;
      }
      try {
        await UsersEntity.delete({ id });
        deleted.push(id);
      } catch (e: any) {
        // Odatda: bog'liq ariza/tarix yozuvlari bor (foreign key).
        skipped.push({ id, reason: e?.message ?? 'delete failed' });
      }
    }

    return { deletedCount: deleted.length, deleted, skipped };
  }

  /**
   * Parol (va ixtiyoriy ravishda username) ni qayta generatsiya qiladi.
   * Ochiq parollar FAQAT shu javobda, bir marta qaytariladi.
   */
  async resetCredentials(options: {
    userIds?: string[];
    includeSuspicious?: boolean;
    rotateUsername?: boolean;
    passwordLength?: number;
  }) {
    const {
      userIds,
      includeSuspicious = false,
      rotateUsername = false,
      passwordLength = 14,
    } = options ?? {};

    const users = await UsersEntity.find({
      where: userIds?.length ? { id: In(userIds) } : {},
      order: { create_data: 'asc' },
    });

    if (!users.length) {
      throw new HttpException('no users matched', HttpStatus.NOT_FOUND);
    }

    const credentials: any[] = [];
    const skipped: any[] = [];

    for (const user of users) {
      if (!includeSuspicious && this.inspect(user).length) {
        skipped.push({
          id: user.id,
          username: user.username,
          reason: 'suspicious — avval ko’rib chiqing',
        });
        continue;
      }

      const newPassword = generatePassword(passwordLength);
      const patch: Partial<UsersEntity> = {
        password: await hashPassword(newPassword),
      };

      let newUsername = user.username;
      if (rotateUsername) {
        const suffix = generatePassword(5).toLowerCase();
        const base = (user.operator_number || 'user').replace(
          /[^a-zA-Z0-9]/g,
          '',
        );
        newUsername = `${base || 'user'}_${suffix}`;
        patch.username = newUsername;
      }

      await UsersEntity.update(user.id, patch);

      credentials.push({
        id: user.id,
        full_name: user.full_name,
        operator_number: user.operator_number,
        username: newUsername,
        password: newPassword,
      });
    }

    return {
      message:
        'Parollar yangilandi. Bu javobni saqlab qoling — ochiq parollar boshqa ko’rsatilmaydi.',
      updatedCount: credentials.length,
      credentials,
      skipped,
    };
  }

  /**
   * Bitta userga aniq username/parol o'rnatish (qo'lda tanlangan qiymatlar).
   */
  async setCredentials(id: string, username?: string, password?: string) {
    const user = await UsersEntity.findOne({ where: { id } });
    if (!user) {
      throw new HttpException('user not found', HttpStatus.NOT_FOUND);
    }
    if (!username && !password) {
      throw new HttpException(
        'username or password required',
        HttpStatus.BAD_REQUEST,
      );
    }

    const patch: Partial<UsersEntity> = {};

    if (username) {
      const normalized = username.trim().toLowerCase();
      const clash = await UsersEntity.findOne({
        where: { username: normalized },
      });
      if (clash && clash.id !== id) {
        throw new HttpException('username already taken', HttpStatus.CONFLICT);
      }
      patch.username = normalized;
    }

    if (password) {
      if (password.trim().length < 10) {
        throw new HttpException(
          'password must be at least 10 characters',
          HttpStatus.BAD_REQUEST,
        );
      }
      patch.password = await hashPassword(password.trim());
    }

    await UsersEntity.update(id, patch);

    return { id, username: patch.username ?? user.username, updated: true };
  }

  /**
   * Bazada qolgan ochiq matnli parollarni hashga ko'chiradi
   * (kirishni kutmasdan, bir martalik migratsiya).
   */
  async hashLegacyPasswords() {
    const users = await UsersEntity.find();
    let migrated = 0;

    for (const user of users) {
      if (user.password && !isHashed(user.password)) {
        await UsersEntity.update(user.id, {
          password: await hashPassword(user.password),
        });
        migrated++;
      }
    }

    return { total: users.length, migrated };
  }

  async validateUser(id: string, pass: string): Promise<any> {
    const user = await UsersEntity.findOne({
      where: { id },
    }).catch(() => {
      throw new HttpException('Forbidden', HttpStatus.FORBIDDEN);
    });
    if (!user) return null;

    const { ok } = await verifyPassword(pass, user.password);
    if (!ok) return null;

    const { password, ...result } = user;
    return result;
  }

  /**
   * JWT payload'ida parol SAQLANMAYDI — payload shunchaki base64,
   * uni istalgan odam ochib o'qiy oladi.
   */
  sign(id: string, role: string) {
    return this.jwtServise.sign({ id, role });
  }

  async verify(token: string) {
    try {
      const verifytoken = await this.jwtServise.verifyAsync(token).catch((e) => {
        throw new HttpException(e.message, HttpStatus.BAD_REQUEST);
      });
      return verifytoken;
    } catch (error) {
      throw new HttpException(error.message, HttpStatus.BAD_REQUEST);
    }
  }
}
