import {
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
  type OAuthTokenVerifier,
} from '@modelcontextprotocol/server';
import { createRemoteJWKSet, jwtVerify } from 'jose';

export class EntraTokenVerifier implements OAuthTokenVerifier {
  private readonly issuer: string;
  private readonly audience: string;
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;

  constructor(tenantId: string, clientId: string) {
    this.issuer = `https://login.microsoftonline.com/${tenantId}/v2.0`;
    this.audience = clientId;
    this.jwks = createRemoteJWKSet(
      new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`),
    );
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: ['RS256'], // never let the token header choose the algorithm
        requiredClaims: ['exp'],
      });

      const { scp, oid, tid, azp, exp } = payload;

      // No scp = app-only token (roles), so there's no user to act for
      if (typeof scp !== 'string' || scp.trim() === '') {
        throw invalidToken('Token has no delegated scopes');
      }
      if (typeof oid !== 'string' || typeof tid !== 'string') {
        throw invalidToken('Token has no user identity');
      }
      if (typeof azp !== 'string' || typeof exp !== 'number') {
        throw invalidToken('Token is missing required claims');
      }

      return {
        token,
        clientId: azp,
        scopes: scp.split(' ').filter(Boolean),
        expiresAt: exp,
        extra: { oid, tid },
      };
    } catch (err) {
      if (err instanceof OAuthError) throw err;
      // jose errors (expired, bad signature, wrong iss/aud): one generic 401, no details to the client
      throw invalidToken('Invalid access token');
    }
  }
}
function invalidToken(message: string) {
  return new OAuthError(OAuthErrorCode.InvalidToken, message);
}
