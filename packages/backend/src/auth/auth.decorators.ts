import {
  SetMetadata,
  createParamDecorator,
  ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Principal, PrincipalType } from './principal';

/** Marks a route as public — the ApiKeyGuard skips it entirely. */
export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Declares which principal type a route requires. Defaults to 'freelancer'.
 * Use `@RequirePrincipal('client')` for the two client-portal endpoints.
 */
export const REQUIRED_PRINCIPAL_KEY = 'requiredPrincipal';
export const RequirePrincipal = (type: PrincipalType) =>
  SetMetadata(REQUIRED_PRINCIPAL_KEY, type);

/** Injects the authenticated principal resolved by the guard. */
export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): Principal => {
    const req = ctx.switchToHttp().getRequest<Request>();
    if (!req.principal) {
      throw new Error('CurrentPrincipal used on a route without the ApiKeyGuard');
    }
    return req.principal;
  },
);
