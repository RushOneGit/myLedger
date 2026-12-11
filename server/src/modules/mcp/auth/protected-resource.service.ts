import {
  getOAuthProtectedResourceMetadataUrl,
  OAuthProtectedResourceMetadata,
} from '@modelcontextprotocol/server';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LEDGER_READ_SCOPE } from './scopes';

@Injectable()
export class ProtectedResourceService {
  readonly metadataUrl: string;
  readonly metadata: OAuthProtectedResourceMetadata;

  constructor(config: ConfigService) {
    const tenantId = config.getOrThrow<string>('ENTRA_TENANT_ID');
    const clientId = config.getOrThrow<string>('ENTRA_CLIENT_ID');
    const resourceUrl = new URL(config.getOrThrow<string>('MCP_RESOURCE_URL'));

    // https://host/mcp → https://host/.well-known/oauth-protected-resource/mcp
    this.metadataUrl = getOAuthProtectedResourceMetadataUrl(resourceUrl);
    this.metadata = {
      resource: resourceUrl.href,
      authorization_servers: [`https://login.microsoftonline.com/${tenantId}/v2.0`],
      // Full scope name: what a client must request from Entra
      scopes_supported: [`api://${clientId}/${LEDGER_READ_SCOPE}`],
      bearer_methods_supported: ['header'], // never in the query string (it would end up in logs)
      resource_name: 'MyLedger',
    };
  }
}
