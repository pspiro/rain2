import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiTags, ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import type { Client, CreateClientResponse } from '@rain2/shared';
import { CurrentPrincipal } from '../../auth/auth.decorators';
import type { Principal } from '../../auth/principal';
import { CreateClientDto, ClientDto, CreateClientResponseDto } from '../../common/dto';
import { ClientService } from './client.service';

@ApiTags('Clients')
@Controller()
export class ClientController {
  constructor(private readonly clients: ClientService) {}

  /** Freelancer key required (default). Returns the client's one-time key. */
  @Post('create-client')
  @HttpCode(201)
  @ApiCreatedResponse({ type: CreateClientResponseDto })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body() body: CreateClientDto,
  ): Promise<CreateClientResponse> {
    return this.clients.create(principal.id, body);
  }

  @Get('get-clients')
  @ApiOkResponse({ type: ClientDto, isArray: true })
  list(@CurrentPrincipal() principal: Principal): Promise<Client[]> {
    return this.clients.listForFreelancer(principal.id);
  }
}
