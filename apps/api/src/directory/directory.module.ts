import { Module } from '@nestjs/common';
import { PagesController } from './pages.controller.js';
import { PeopleController } from './people.controller.js';

/** Business Pages and people search. */
@Module({ controllers: [PagesController, PeopleController] })
export class DirectoryModule {}
