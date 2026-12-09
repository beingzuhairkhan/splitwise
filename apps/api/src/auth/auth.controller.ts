import { BadRequestException, Body, Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthService, LoginSchema, RegisterSchema } from './auth.service';
import { CurrentUser, Public } from './auth.decorators';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  register(@Body() body: unknown) {
    return this.auth.register(RegisterSchema.parse(body));
  }

  @Public()
  @Post('login')
  login(@Body() body: unknown) {
    return this.auth.login(LoginSchema.parse(body));
  }

  @Public()
  @Post('refresh')
  refresh(@Body() body: { refreshToken?: string }) {
    if (!body.refreshToken) throw new BadRequestException('refreshToken is required');
    return this.auth.refresh(body.refreshToken);
  }

  @ApiBearerAuth()
  @Get('me')
  profile(@CurrentUser() user: { id: string }) {
    return this.auth.profile(user.id);
  }

  @ApiBearerAuth()
  @Post('logout')
  logout(@CurrentUser() user: { id: string }, @Body() body: { refreshToken?: string }) {
    return this.auth.logout(user.id, body.refreshToken);
  }
}
