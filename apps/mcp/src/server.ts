import { McpServer } from "@modelcontextprotocol/server";
import type { ConnectionIdentity } from './identity.js';
import { registerFindWalkins } from './tools/find-walkins.js';
import { setDemoWalkins } from './api/walkins.js';
import { withOAuthToolMetadata } from './oauthMetadata.js';
import { buildInstructions } from './server/instructions.js';
import { registerPrompts } from './server/prompts.js';
import { registerAccountTools, registerCdnTools, registerListingTools, registerModerationTools, registerWidgetTools } from './server/tools-registration.js';

export { TOOL_GROUPS, assertToolSurfaceHasNoDuplicates } from './server/tool-surface.js';

const SERVER_NAME = 'fresherflow';
const SERVER_VERSION = '1.9.3';

/**
 * Build a fresh MCP server for one authenticated caller.
 *
 * A new instance is created per HTTP request (see `worker.ts`), which is why
 * the tool list can be role-filtered without any session state: a moderator's
 * connection sees the moderation and listing-editing tools, a normal account's
 * connection does not see them at all.
 *
 * Every tool still enforces its own permission on the API, so a filtered list is
 * a usability decision, not the security boundary. The boundary is RBAC.
 *
 * `resourceMetadataUrl` is the protected-resource document this Worker serves
 * for the resource. It is passed in rather than derived, because this module
 * never knows the Worker's own origin, and it goes into the tool-level re-link
 * challenge ChatGPT needs before it will offer to link at all.
 */
export function createFresherFlowMcpServer(identity: ConnectionIdentity | null, publicSiteUrl: string, catalogBaseUrl?: string, resourceMetadataUrl?: string, supportsApps = false, demoWalkins?: readonly unknown[]): McpServer {
  // Local demo fixture, set only by the worker when FF_DEMO_WALKINS=true.
  setDemoWalkins(demoWalkins ?? null);
  const server = new McpServer(
    {
      name: SERVER_NAME,
      title: 'FresherFlow',
      version: SERVER_VERSION,
      description: 'Add and find fresher jobs, internships and walk-in drives on FresherFlow, a job and walk-in opportunity platform for India. Moderator accounts publish on submit and can edit listings; other accounts submit drafts for review.',
      websiteUrl: publicSiteUrl,
      icons: [
        {
          src: `${publicSiteUrl}/icon-512x512.png`,
          mimeType: 'image/png',
          sizes: ['512x512'],
        },
      ],
    },
    {
      // The tool list is fixed per request and no list_changed notification is
      // ever published, so don't advertise the capability — modern clients use
      // it to decide whether to open a subscriptions/listen stream. Without the
      // pre-declaration, registerTool defaults it to true.
      capabilities: { tools: { listChanged: false } },
      instructions: buildInstructions(identity, supportsApps),
    },
  );

  // Before any tool is registered: the wrapper installs the `securitySchemes`
  // metadata and the 401-to-challenge conversion on `registerTool` itself, so a
  // tool registered first would carry neither.
  if (resourceMetadataUrl) {
    withOAuthToolMetadata(server, {
      resourceMetadataUrl,
      // `identity === null` only happens on the public endpoint, where the
      // read-only job tools are callable without a link.
      anonymousAllowed: identity === null,
    });
  }

  // Prompts first: they are the user-facing entry points and never change the
  // tool list.
  registerPrompts(server, identity);

  // Catalog tools are public: they read the published-listing snapshot and
  // never carry account state, on either endpoint.
  registerCdnTools(server, catalogBaseUrl ?? '', publicSiteUrl);
  registerFindWalkins(server, identity, publicSiteUrl);

  registerWidgetTools(server, identity);

  if (identity) {
    // Every account tool runs as the signed-in caller. The API re-checks each
    // permission, so this filtered list is usability, not the security boundary.
    registerAccountTools(server, publicSiteUrl);

    // Register from the capability the API enforced, not from the role label:
    // a staff account whose grants are missing must not be offered a tool that
    // would answer 403.
    registerModerationTools(server, identity);

    // `create_listing` is deliberately NOT registered: `submit_opportunity`
    // already covers "add this posting", and two creation tools with two
    // different contracts is what made an agent publish a walk-in with no
    // venue. The API route still exists for the pipeline's service key; the
    // MCP surface has one creation path.
    if (identity.capabilities.createFullListing || identity.capabilities.editFullListing) {
      registerListingTools(server);
    }
  }

  return server;
}
