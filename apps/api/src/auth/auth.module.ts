import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { OAuthService } from './oauth.service.js';
import { SessionMiddleware, SessionService } from './session.service.js';

@Module({ controllers: [AuthController], providers: [OAuthService, SessionService, SessionMiddleware], exports: [SessionService, SessionMiddleware] })
export class AuthModule {}
