import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Client, CreateClientResponse } from '@rain2/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../../auth/auth.service';
import { toClientDto } from '../../common/mappers';
import { withSpan } from '../../telemetry/with-span';

@Injectable()
export class ClientService {
  private readonly logger = new Logger(ClientService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  /** Create a client under a freelancer; mint + return its one-time API key. */
  async create(
    freelancerId: string,
    input: { name: string; email: string },
  ): Promise<CreateClientResponse> {
    return withSpan(
      'client.create',
      async () => {
        const apiKey = this.auth.generateApiKey();
        const apiKeyHash = this.auth.hashApiKey(apiKey);
        try {
          const row = await this.prisma.client.create({
            data: { freelancerId, name: input.name, email: input.email, apiKeyHash },
          });
          this.logger.log(`Client created: ${row.id} for freelancer ${freelancerId}`);
          return { ...toClientDto(row), apiKey };
        } catch (e) {
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
            this.logger.warn(`create-client rejected: email already in use (${input.email})`);
            throw new ConflictException('A client with that email already exists');
          }
          this.logger.error('create-client failed', e instanceof Error ? e.stack : String(e));
          throw e;
        }
      },
      { freelancerId },
    );
  }

  async listForFreelancer(freelancerId: string): Promise<Client[]> {
    return withSpan(
      'client.list',
      async () => {
        const rows = await this.prisma.client.findMany({
          where: { freelancerId },
          orderBy: { createdAt: 'asc' },
        });
        return rows.map(toClientDto);
      },
      { freelancerId },
    );
  }
}
