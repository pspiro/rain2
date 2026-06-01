import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags, ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import type { CheckoutResponse, Payment } from '@rain2/shared';
import { CurrentPrincipal, Public } from '../../auth/auth.decorators';
import type { Principal } from '../../auth/principal';
import {
  CheckoutDto,
  CreatePaymentDto,
  ClientProjectFilterQueryDto,
  CheckoutResponseDto,
  PaymentDto,
} from '../../common/dto';
import { CheckoutService } from './checkout.service';
import { PaymentService } from './payment.service';

@Controller()
export class PaymentController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly payments: PaymentService,
  ) {}

  /** Public — the client pay page calls this with no api-key. */
  @ApiTags('For use by clients')
  @Public()
  @Post('checkout')
  @HttpCode(200)
  @ApiOkResponse({ type: CheckoutResponseDto })
  createCheckout(@Body() body: CheckoutDto): Promise<CheckoutResponse> {
    return this.checkout.create(body.projectId, body.method);
  }

  /** Freelancer records a payment made offline (manual credit to the project). */
  @ApiTags('Payments')
  @Post('create-payment')
  @HttpCode(201)
  @ApiCreatedResponse({ type: PaymentDto })
  createPayment(
    @CurrentPrincipal() principal: Principal,
    @Body() body: CreatePaymentDto,
  ): Promise<Payment> {
    return this.payments.createManual(principal.id, body);
  }

  @ApiTags('Payments')
  @Get('get-payments')
  @ApiOkResponse({ type: PaymentDto, isArray: true })
  list(
    @CurrentPrincipal() principal: Principal,
    @Query() query: ClientProjectFilterQueryDto,
  ): Promise<Payment[]> {
    return this.payments.listForFreelancer(principal.id, query);
  }

  @ApiTags('Payments')
  @Get('get-payment/:id')
  @ApiOkResponse({ type: PaymentDto })
  get(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Payment> {
    return this.payments.getForFreelancer(principal.id, id);
  }
}
