import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags, ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import type {
  Project,
  ProjectDetail,
  ProjectSummary,
  ProjectPaySummary,
  ClientProjectDetail,
} from '@rain2/shared';
import { CurrentPrincipal, Public, RequirePrincipal } from '../../auth/auth.decorators';
import type { Principal } from '../../auth/principal';
import {
  CreateProjectDto,
  ClientFilterQueryDto,
  ProjectDto,
  ProjectDetailDto,
  ProjectSummaryDto,
  ProjectPaySummaryDto,
  ClientProjectDetailDto,
} from '../../common/dto';
import { ProjectService } from './project.service';

@Controller()
export class ProjectController {
  constructor(private readonly projects: ProjectService) {}

  // -- freelancer -----------------------------------------------------------

  @ApiTags('Projects')
  @Post('create-project')
  @HttpCode(201)
  @ApiCreatedResponse({ type: ProjectDto })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body() body: CreateProjectDto,
  ): Promise<Project> {
    return this.projects.create(principal.id, body);
  }

  @ApiTags('Projects')
  @Get('get-projects')
  @ApiOkResponse({ type: ProjectDto, isArray: true })
  list(
    @CurrentPrincipal() principal: Principal,
    @Query() query: ClientFilterQueryDto,
  ): Promise<Project[]> {
    return this.projects.listForFreelancer(principal.id, query.clientId);
  }

  @ApiTags('Projects')
  @Get('get-project/:id')
  @ApiOkResponse({ type: ProjectDetailDto })
  get(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProjectDetail> {
    return this.projects.getForFreelancer(principal.id, id);
  }

  // -- public pay page ------------------------------------------------------

  @ApiTags('For use by clients')
  @Public()
  @Get('get-pay-summary/:id')
  @ApiOkResponse({ type: ProjectPaySummaryDto })
  paySummary(@Param('id', ParseUUIDPipe) id: string): Promise<ProjectPaySummary> {
    return this.projects.getPaySummary(id);
  }

  // -- client portal --------------------------------------------------------

  @ApiTags('For use by clients')
  @RequirePrincipal('client')
  @Get('get-projects-for-client')
  @ApiOkResponse({ type: ProjectSummaryDto, isArray: true })
  listForClient(@CurrentPrincipal() principal: Principal): Promise<ProjectSummary[]> {
    return this.projects.listForClient(principal.id);
  }

  @ApiTags('For use by clients')
  @RequirePrincipal('client')
  @Get('get-project-for-client/:id')
  @ApiOkResponse({ type: ClientProjectDetailDto })
  getForClient(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ClientProjectDetail> {
    return this.projects.getForClient(principal.id, id);
  }
}
