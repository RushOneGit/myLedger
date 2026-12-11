import { Controller, Get } from '@nestjs/common';
import type { OAuthProtectedResourceMetadata } from '@modelcontextprotocol/server';
import { ProtectedResourceService } from './protected-resource.service';

// No @UseGuards: clients read this before they have a token
@Controller('.well-known/oauth-protected-resource')
export class ProtectedResourceController {
  constructor(private readonly protectedResource: ProtectedResourceService) {}

  // Path must mirror MCP_RESOURCE_URL's path (/mcp), per RFC 9728
  @Get('mcp')
  get(): OAuthProtectedResourceMetadata {
    return this.protectedResource.metadata;
  }
}
