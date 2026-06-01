import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags, ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import type { Invoice } from '@rain2/shared';
import { CurrentPrincipal } from '../../auth/auth.decorators';
import type { Principal } from '../../auth/principal';
import {
  CreateInvoiceDto,
  UpdateInvoiceDto,
  SendInvoiceDto,
  ClientProjectFilterQueryDto,
  InvoiceDto,
} from '../../common/dto';
import { InvoiceService } from './invoice.service';

@ApiTags('Invoices')
@Controller()
export class InvoiceController {
  constructor(private readonly invoices: InvoiceService) {}

  @Post('create-invoice')
  @HttpCode(201)
  @ApiCreatedResponse({ type: InvoiceDto })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body() body: CreateInvoiceDto,
  ): Promise<Invoice> {
    return this.invoices.create(principal.id, body);
  }

  @Get('get-invoices')
  @ApiOkResponse({ type: InvoiceDto, isArray: true })
  list(
    @CurrentPrincipal() principal: Principal,
    @Query() query: ClientProjectFilterQueryDto,
  ): Promise<Invoice[]> {
    return this.invoices.list(principal.id, query);
  }

  @Get('get-invoice/:id')
  @ApiOkResponse({ type: InvoiceDto })
  get(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Invoice> {
    return this.invoices.get(principal.id, id);
  }

  @Post('send-invoice')
  @HttpCode(200)
  @ApiOkResponse({ type: InvoiceDto })
  send(
    @CurrentPrincipal() principal: Principal,
    @Body() body: SendInvoiceDto,
  ): Promise<Invoice> {
    return this.invoices.send(principal.id, body.invoiceId);
  }

  @Post('update-invoice')
  @HttpCode(200)
  @ApiOkResponse({ type: InvoiceDto })
  update(
    @CurrentPrincipal() principal: Principal,
    @Body() body: UpdateInvoiceDto,
  ): Promise<Invoice> {
    return this.invoices.update(principal.id, body);
  }
}
