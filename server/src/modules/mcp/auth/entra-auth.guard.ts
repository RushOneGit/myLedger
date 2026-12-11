import { CanActivate, ExecutionContext, HttpException, Injectable } from '@nestjs/common';
import { EntraTokenVerifier } from './entra-token.verifier';
import { ConfigService } from '@nestjs/config';
import { UserService } from '../../user/user.service';
import {
  AuthInfo,
  bearerAuthChallengeResponse,
  OAuthError,
  OAuthErrorCode,
  verifyBearerToken,
} from '@modelcontextprotocol/server';
import type { Request, Response } from 'express';
import { LEDGER_READ_SCOPE } from './scopes';
import { ProtectedResourceService } from './protected-resource.service';

/** Express request after this guard: `auth` is what toNodeHandler forwards as authInfo. */
export type McpHttpRequest = Request & { auth?: AuthInfo };

@Injectable()
export class EntraAuthGuard implements CanActivate {
  private readonly verifier: EntraTokenVerifier;

  constructor(
    config: ConfigService,
    private readonly userService: UserService,
    private readonly protectedResource: ProtectedResourceService,
  ) {
    this.verifier = new EntraTokenVerifier(
      config.getOrThrow<string>('ENTRA_TENANT_ID'),
      config.getOrThrow<string>('ENTRA_CLIENT_ID'),
    );
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<McpHttpRequest>();
    const res = http.getResponse<Response>();

    try {
      const authInfo = await verifyBearerToken(req.headers.authorization, {
        verifier: this.verifier,
        requiredScopes: [LEDGER_READ_SCOPE],
        resourceMetadataUrl: this.protectedResource.metadataUrl,
      });

      const { oid, tid } = authInfo.extra as { oid: string; tid: string };
      const user = await this.userService.findByEntraIdentity(oid, tid);
      if (!user) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, 'Unknown user');
      }
      req.auth = {
        ...authInfo,
        extra: { ...authInfo.extra, userId: user.id },
      };
      return true;
    } catch (err) {
      // SDK builds the right 401/403 + WWW-Authenticate; translate it into Nest
      const challenge = bearerAuthChallengeResponse(err, {
        requiredScopes: [LEDGER_READ_SCOPE],
        resourceMetadataUrl: this.protectedResource.metadataUrl,
      });
      const wwwAuthenticate = challenge.headers.get('www-authenticate');
      if (wwwAuthenticate) res.setHeader('WWW-Authenticate', wwwAuthenticate);

      const body = (await challenge.json().catch(() => ({ error: 'invalid_token' }))) as Record<
        string,
        unknown
      >;
      throw new HttpException(body, challenge.status);
    }
  }
}
