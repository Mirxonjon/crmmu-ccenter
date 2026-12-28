import {
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Patch,
  Param,
  Get,
  Query,
  Delete,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard, Throttle } from '@nestjs/throttler';
import { AuthServise } from './auth.service';
import { Controller } from '@nestjs/common';
import { CreateUserDto } from './dto/create_user.dto';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SingInUserDto } from './dto/sign_in-user.dto';
import { UpdateControlUserDto } from './dto/update-conrolUser.dto';
import { RequiredRoles } from './guards/roles.decorator';
import { MaintenanceGuard } from './guards/maintenance.guard';
import {
  DeleteUsersDto,
  ResetCredentialsDto,
  SetCredentialsDto,
} from './dto/maintenance.dto';
import { RolesEnum } from 'src/types';

@Controller('Auth')
@ApiTags('Auth')
export class AuthController {
  constructor(private readonly service: AuthServise) {}

  @Post('/user/register')
  @RequiredRoles(RolesEnum.ADMIN)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Faqat admin tokeni bilan' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['username', 'role', 'password'],
      properties: {
        full_name: {
          type: 'string',
          default: `Eshmat Eshmatov Eshmat o'g'li`,
        },
        operator_number: {
          type: 'string',
          default: `1233`,
        },
        username: {
          type: 'string',
          default: `operator1`,
        },
        role: {
          type: 'string',
          default: 'operator',
        },
        password: {
          type: 'string',
          default: 'kamida-10-belgi',
        },
      },
    },
  })
  register(@Body() body: CreateUserDto) {
    return this.service.createUser(body);
  }

  @Post('user/signIn')
  @UseGuards(ThrottlerGuard)
  @Throttle(10, 60)
  @HttpCode(HttpStatus.OK)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['username', 'password'],
      properties: {
        username: {
          type: 'string',
          default: `operator1`,
        },
        password: {
          type: 'string',
          default: '123',
        },
      },
    },
  })
  signIn(@Body() body: SingInUserDto) {
    return this.service.signIn(body);
  }

  /**
   * Login sahifasidagi ro'yxat uchun. Faqat `{id, full_name, username}`.
   * `getUser/all` o'rniga shu ishlatilishi kerak.
   */
  @Get('loginList')
  @UseGuards(ThrottlerGuard)
  @Throttle(30, 60)
  @ApiOkResponse()
  @ApiOperation({ summary: 'Login sahifasi uchun minimal ro‘yxat' })
  async loginList() {
    return await this.service.getLoginList();
  }

  // TODO(xavfsizlik): frontend `loginList` ga o'tgach, bu endpointga
  // `@RequiredRoles(RolesEnum.ADMIN)` qo'yilsin.
  @Get('getUser/all')
  @ApiBadRequestResponse()
  @ApiNotFoundResponse()
  @ApiOkResponse()
  @ApiOperation({ summary: 'write role or null (parolsiz qaytaradi)' })
  async findall(
    @Query('search') search: string,
    @Query('role') role: string,
    @Query('page') page: string,
    @Query('pageSize') pageSize: string,
  ) {
    return await this.service.getAllControlUsers(
      search,
      role,
      +page,
      +pageSize,
    );
  }

  @Patch('/updateUser/:id')
  @RequiredRoles(RolesEnum.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Faqat admin tokeni bilan' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        full_name: {
          type: 'string',
          default: `Eshmat Eshmatov Eshmat o'g'li`,
        },
        operator_number: {
          type: 'string',
          default: `1233`,
        },
        username: {
          type: 'string',
          default: `operator`,
        },
        role: {
          type: 'string',
          default: 'moderator',
        },
        password: {
          type: 'string',
          default: '123',
        },
      },
    },
  })
  @ApiBadRequestResponse()
  @ApiNotFoundResponse()
  async updateControlUser(
    @Param('id') id: string,
    @Body() updateControlUserDto: UpdateControlUserDto,
  ) {
    await this.service.updateControlUser(id, updateControlUserDto);
  }

  @RequiredRoles(RolesEnum.ADMIN)
  @Delete('/deleteUser/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBadRequestResponse()
  @ApiNotFoundResponse()
  @ApiNoContentResponse()
  async deleteControlUser(@Param('id') id: string): Promise<void> {
    await this.service.deleteControlUser(id);
  }

  // ---------------------------------------------------------------------
  // Maintenance — `Authorization: Bearer <MAINTENANCE_TOKEN>` talab qiladi.
  // Bu token `.env` da turadi va qo'lda generatsiya qilinadi.
  // ---------------------------------------------------------------------

  @Get('maintenance/suspicious')
  @UseGuards(MaintenanceGuard)
  @ApiHeader({ name: 'Authorization', description: 'Bearer <MAINTENANCE_TOKEN>' })
  @ApiOperation({
    summary: 'Shubhali akkauntlar hisoboti (hech narsa o‘chirmaydi)',
  })
  async suspicious() {
    return await this.service.listSuspiciousUsers();
  }

  @Post('maintenance/delete-users')
  @UseGuards(MaintenanceGuard)
  @HttpCode(HttpStatus.OK)
  @ApiHeader({ name: 'Authorization', description: 'Bearer <MAINTENANCE_TOKEN>' })
  @ApiOperation({ summary: 'Tanlangan akkauntlarni ommaviy o‘chirish' })
  async deleteUsers(@Body() body: DeleteUsersDto) {
    return await this.service.deleteUsersByIds(body.ids);
  }

  @Post('maintenance/reset-credentials')
  @UseGuards(MaintenanceGuard)
  @HttpCode(HttpStatus.OK)
  @ApiHeader({ name: 'Authorization', description: 'Bearer <MAINTENANCE_TOKEN>' })
  @ApiOperation({
    summary: 'Parolni (va ixtiyoriy username) qayta generatsiya qilish',
  })
  async resetCredentials(@Body() body: ResetCredentialsDto) {
    return await this.service.resetCredentials(body);
  }

  @Patch('maintenance/credentials/:id')
  @UseGuards(MaintenanceGuard)
  @HttpCode(HttpStatus.OK)
  @ApiHeader({ name: 'Authorization', description: 'Bearer <MAINTENANCE_TOKEN>' })
  @ApiOperation({ summary: 'Bitta userga aniq username/parol o‘rnatish' })
  async setCredentials(
    @Param('id') id: string,
    @Body() body: SetCredentialsDto,
  ) {
    return await this.service.setCredentials(id, body.username, body.password);
  }

  @Post('maintenance/hash-legacy-passwords')
  @UseGuards(MaintenanceGuard)
  @HttpCode(HttpStatus.OK)
  @ApiHeader({ name: 'Authorization', description: 'Bearer <MAINTENANCE_TOKEN>' })
  @ApiOperation({ summary: 'Qolgan ochiq matnli parollarni hashga ko‘chirish' })
  async hashLegacy() {
    return await this.service.hashLegacyPasswords();
  }
}
