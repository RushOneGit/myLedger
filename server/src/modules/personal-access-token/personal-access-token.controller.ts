import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ApiTags } from '@nestjs/swagger';
import { PersonalAccessTokenService } from './personal-access-token.service';
import { CreatePersonalAccessTokenDto } from './dtos/create-personal-access-token.dto';
import {
  CreatedPersonalAccessTokenDto,
  PersonalAccessTokenDto,
} from './dtos/personal-access-token-response.dto';

@ApiTags('Personal access tokens')
@UseGuards(JwtAuthGuard)
@Controller('me/access-tokens')
export class PersonalAccessTokenController {
  constructor(private readonly personalAccessTokenService: PersonalAccessTokenService) {}

  @Get()
  list(@CurrentUser() userId: string): Promise<PersonalAccessTokenDto[]> {
    return this.personalAccessTokenService.list(userId);
  }

  @Post()
  create(
    @CurrentUser() userId: string,
    @Body() dto: CreatePersonalAccessTokenDto,
  ): Promise<CreatedPersonalAccessTokenDto> {
    return this.personalAccessTokenService.create(userId, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(@CurrentUser() userId: string, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.personalAccessTokenService.revoke(userId, id);
  }
}
