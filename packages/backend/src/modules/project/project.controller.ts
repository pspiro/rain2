import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import type {
  Project,
  ProjectDetail,
  ProjectSummary,
  ProjectPaySummary,
  ClientProjectDetail,
} from '@rain2/shared';
import { CurrentPrincipal, Public, RequirePrincipal } from '../../auth/auth.decorators';
import type { Principal } from '../../auth/principal';
import { CreateProjectDto, ClientFilterQueryDto } from '../../common/dto';
import { ProjectService } from './project.service';

@Controller()
export class ProjectController {
  constructor(private readonly projects: ProjectService) {}

  // -- freelancer -----------------------------------------------------------

  @Post('create-project')
  @HttpCode(201)
  create(
    @CurrentPrincipal() principal: Principal,
    @Body() body: CreateProjectDto,
  ): Promise<Project> {
    return this.projects.create(principal.id, body);
  }

  @Get('get-projects')
  list(
    @CurrentPrincipal() principal: Principal,
    @Query() query: ClientFilterQueryDto,
  ): Promise<Project[]> {
    return this.projects.listForFreelancer(principal.id, query.clientId);
  }

  @Get('get-project/:id')
  get(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProjectDetail> {
    return this.projects.getForFreelancer(principal.id, id);
  }

  // -- public pay page ------------------------------------------------------

  @Public()
  @Get('get-pay-summary/:id')
  paySummary(@Param('id', ParseUUIDPipe) id: string): Promise<ProjectPaySummary> {
    return this.projects.getPaySummary(id);
  }

  // -- client portal --------------------------------------------------------

  @RequirePrincipal('client')
  @Get('get-projects-for-client')
  listForClient(@CurrentPrincipal() principal: Principal): Promise<ProjectSummary[]> {
    return this.projects.listForClient(principal.id);
  }

  @RequirePrincipal('client')
  @Get('get-project-for-client/:id')
  getForClient(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ClientProjectDetail> {
    return this.projects.getForClient(principal.id, id);
  }
}
