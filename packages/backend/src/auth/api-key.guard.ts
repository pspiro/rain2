import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { withSpan } from '../telemetry/with-span';
import {
  IS_PUBLIC_KEY,
  REQUIRED_PRINCIPAL_KEY,
} from './auth.decorators';
import type { Principal, PrincipalType } from './principal';

/**
 * App-managed API-key auth (NOT API Gateway usage plans). Resolves the
 * `x-api-key` header to a freelancer or client principal by hash lookup.
 *
 * - `@Public()` routes skip the guard (pay page, checkout, webhooks,
 *   create-freelancer). OPTIONS preflights are also let through so CORS works.
 * - Other routes require a principal; `@RequirePrincipal('client')` narrows to
 *   client keys. Default required type is 'freelancer'.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  private readonly logger = new Logger(ApiKeyGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();

    // Let CORS preflight through untouched.
    if (req.method === 'OPTIONS') return true;

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const headerVal = req.headers['x-api-key'];
    const key = Array.isArray(headerVal) ? headerVal[0] : headerVal;
    if (!key) {
      this.logger.warn(`Missing x-api-key on ${req.method} ${req.originalUrl ?? req.url}`);
      throw new UnauthorizedException('Missing x-api-key header');
    }

    const hash = this.auth.hashApiKey(key);
    const principal = await this.resolvePrincipal(hash);
    if (!principal) {
      this.logger.warn(`Invalid API key on ${req.method} ${req.originalUrl ?? req.url}`);
      throw new UnauthorizedException('Invalid API key');
    }

    const required: PrincipalType =
      this.reflector.getAllAndOverride<PrincipalType>(REQUIRED_PRINCIPAL_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 'freelancer';

    if (principal.type !== required) {
      this.logger.warn(
        `Principal ${principal.type}:${principal.id} attempted a ${required}-only route ${req.method} ${req.originalUrl ?? req.url}`,
      );
      throw new ForbiddenException(
        `This endpoint requires a ${required} key`,
      );
    }

    req.principal = principal;
    return true;
  }

  private async resolvePrincipal(hash: string): Promise<Principal | null> {
    // Manual span over the two key-lookup queries — auth latency is worth seeing
    // on the trace, and a slow lookup here gates every authenticated request.
    return withSpan('auth.resolvePrincipal', async () => {
      const freelancer = await this.prisma.freelancer.findFirst({
        where: { apiKeyHash: hash },
        select: { id: true },
      });
      if (freelancer) return { type: 'freelancer', id: freelancer.id } as Principal;

      const client = await this.prisma.client.findFirst({
        where: { apiKeyHash: hash },
        select: { id: true },
      });
      if (client) return { type: 'client', id: client.id } as Principal;

      return null;
    });
  }
}
