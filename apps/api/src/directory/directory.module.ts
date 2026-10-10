import { Module } from '@nestjs/common';
import { TrustModule } from '../trust/trust.module.js';
import { OrganizationClaimsController, OrganizationsController } from './organizations.controller.js';
import { PeopleController } from './people.controller.js';

/** Organizations (open CVs, formerly Business Pages) and people search. */
@Module({ imports: [TrustModule], controllers: [OrganizationsController, OrganizationClaimsController, PeopleController] })
export class DirectoryModule {}
