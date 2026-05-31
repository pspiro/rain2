import { Body, Controller, Post, HttpCode } from '@nestjs/common';
import type { CreateFreelancerResponse } from '@rain2/shared';
import { Public } from '../../auth/auth.decorators';
import { CreateFreelancerDto } from '../../common/dto';
import { FreelancerService } from './freelancer.service';

@Controller()
export class FreelancerController {
  constructor(private readonly freelancers: FreelancerService) {}

  /** Public — anyone may create a freelancer; the API key is returned once. */
  @Public()
  @Post('create-freelancer')
  @HttpCode(201)
  create(@Body() body: CreateFreelancerDto): Promise<CreateFreelancerResponse> {
    return this.freelancers.create(body);
  }
}
