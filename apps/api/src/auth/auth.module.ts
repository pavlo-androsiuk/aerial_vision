import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { SocialAuthService } from './social-auth.service';
import { TokenService } from './token.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, TokenService, PasswordService, SocialAuthService],
  exports: [AuthService, TokenService, PasswordService],
})
export class AuthModule {}
