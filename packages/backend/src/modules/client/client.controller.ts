import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import type { Client, CreateClientResponse } from '@rain2/shared';
import { CurrentPrincipal } from '../../auth/auth.decorators';
import type { Principal } from '../../auth/principal';
import { CreateClientDto } from '../../common/dto';
import { ClientService } from './client.service';

@Controller()
export class ClientController {
  constructor(private readonly clients: ClientService) {}

  /** Freelancer key required (default). Returns the client's one-time key. */
  @Post('create-client')
  @HttpCode(201)
  create(
    @CurrentPrincipal() principal: Principal,
    @Body() body: CreateClientDto,
  ): Promise<CreateClientResponse> {
    return this.clients.create(principal.id, body);
  }

  @Get('get-clients')
  list(@CurrentPrincipal() principal: Principal): Promise<Client[]> {
    return this.clients.listForFreelancer(principal.id);
  }
}
