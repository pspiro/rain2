import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CreateFreelancerResponse } from '@rain2/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../../auth/auth.service';
import { toFreelancerDto } from '../../common/mappers';

@Injectable()
export class FreelancerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  /** Create a freelancer and return the plaintext API key exactly once. */
  async create(input: { name: string; email: string }): Promise<CreateFreelancerResponse> {
    const apiKey = this.auth.generateApiKey();
    const apiKeyHash = this.auth.hashApiKey(apiKey);
    try {
      const row = await this.prisma.freelancer.create({
        data: { name: input.name, email: input.email, apiKeyHash },
      });
      return { ...toFreelancerDto(row), apiKey };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('A freelancer with that email already exists');
      }
      throw e;
    }
  }
}
