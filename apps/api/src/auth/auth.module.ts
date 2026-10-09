import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { CodeService } from './code.service.js';
import { SessionMiddleware, SessionService } from './session.service.js';

@Module({ controllers: [AuthController], providers: [CodeService, SessionService, SessionMiddleware], exports: [SessionService, SessionMiddleware] })
export class AuthModule {}
