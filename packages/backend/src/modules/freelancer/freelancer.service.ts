import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CreateFreelancerResponse } from '@rain2/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../../auth/auth.service';
import { toFreelancerDto } from '../../common/mappers';
import { withSpan } from '../../telemetry/with-span';

@Injectable()
export class FreelancerService {
  private readonly logger = new Logger(FreelancerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  /** Create a freelancer and return the plaintext API key exactly once. */
  async create(input: { name: string; email: string }): Promise<CreateFreelancerResponse> {
    return withSpan('freelancer.create', async () => {
      const apiKey = this.auth.generateApiKey();
      const apiKeyHash = this.auth.hashApiKey(apiKey);
      try {
        const row = await this.prisma.freelancer.create({
          data: { name: input.name, email: input.email, apiKeyHash },
        });
        this.logger.log(`Freelancer created: ${row.id}`);
        return { ...toFreelancerDto(row), apiKey };
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          this.logger.warn(`create-freelancer rejected: email already in use (${input.email})`);
          throw new ConflictException('A freelancer with that email already exists');
        }
        this.logger.error(
          'create-freelancer failed',
          e instanceof Error ? e.stack : String(e),
        );
        throw e;
      }
    });
  }
}
