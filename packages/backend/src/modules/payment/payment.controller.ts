import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import type { CheckoutResponse, Payment } from '@rain2/shared';
import { CurrentPrincipal, Public } from '../../auth/auth.decorators';
import type { Principal } from '../../auth/principal';
import { CheckoutDto, ClientProjectFilterQueryDto } from '../../common/dto';
import { CheckoutService } from './checkout.service';
import { PaymentService } from './payment.service';

@Controller()
export class PaymentController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly payments: PaymentService,
  ) {}

  /** Public — the client pay page calls this with no api-key. */
  @Public()
  @Post('checkout')
  @HttpCode(200)
  createCheckout(@Body() body: CheckoutDto): Promise<CheckoutResponse> {
    return this.checkout.create(body.projectId, body.method);
  }

  @Get('get-payments')
  list(
    @CurrentPrincipal() principal: Principal,
    @Query() query: ClientProjectFilterQueryDto,
  ): Promise<Payment[]> {
    return this.payments.listForFreelancer(principal.id, query);
  }
}
