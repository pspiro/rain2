import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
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
      throw new UnauthorizedException('Missing x-api-key header');
    }

    const hash = this.auth.hashApiKey(key);
    const principal = await this.resolvePrincipal(hash);
    if (!principal) {
      throw new UnauthorizedException('Invalid API key');
    }

    const required: PrincipalType =
      this.reflector.getAllAndOverride<PrincipalType>(REQUIRED_PRINCIPAL_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 'freelancer';

    if (principal.type !== required) {
      throw new ForbiddenException(
        `This endpoint requires a ${required} key`,
      );
    }

    req.principal = principal;
    return true;
  }

  private async resolvePrincipal(hash: string): Promise<Principal | null> {
    const freelancer = await this.prisma.freelancer.findFirst({
      where: { apiKeyHash: hash },
      select: { id: true },
    });
    if (freelancer) return { type: 'freelancer', id: freelancer.id };

    const client = await this.prisma.client.findFirst({
      where: { apiKeyHash: hash },
      select: { id: true },
    });
    if (client) return { type: 'client', id: client.id };

    return null;
  }
}
