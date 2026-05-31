import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Client, CreateClientResponse } from '@rain2/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../../auth/auth.service';
import { toClientDto } from '../../common/mappers';

@Injectable()
export class ClientService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  /** Create a client under a freelancer; mint + return its one-time API key. */
  async create(
    freelancerId: string,
    input: { name: string; email: string },
  ): Promise<CreateClientResponse> {
    const apiKey = this.auth.generateApiKey();
    const apiKeyHash = this.auth.hashApiKey(apiKey);
    try {
      const row = await this.prisma.client.create({
        data: { freelancerId, name: input.name, email: input.email, apiKeyHash },
      });
      return { ...toClientDto(row), apiKey };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('A client with that email already exists');
      }
      throw e;
    }
  }

  async listForFreelancer(freelancerId: string): Promise<Client[]> {
    const rows = await this.prisma.client.findMany({
      where: { freelancerId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toClientDto);
  }
}
