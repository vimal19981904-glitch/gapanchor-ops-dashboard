import { prisma } from '@/lib/prisma';
import type { EmailConnectionStatus, OutlookFolderNode } from './types';

export const EMAIL_AGENT_GRAPH_SERVICE = 'email_agent_graph';
const LEGACY_GRAPH_SERVICE = 'microsoft_graph';
const DEFAULT_OUTLOOK_EMAIL = 'contact@gapanchor.com';

const EMAIL_AGENT_DELEGATED_SCOPE =
  'openid profile email Mail.Read Mail.ReadWrite Mail.Send offline_access';

interface StoredGraphTokenMeta {
  accountEmail?: string;
  accessToken?: string;
  refreshToken?: string;
  scope?: string;
  expiresAt?: number;
  connectedAt?: string;
}

export interface ResolvedGraphAuth {
  accessToken: string;
  accountEmail: string;
  mode: 'delegated' | 'app_only';
  grantedScopes: string[];
  mailSendGranted: boolean;
  connectedAt: string | null;
}

function parseScopes(scopeStr?: string | null): string[] {
  if (!scopeStr) return [];
  return scopeStr
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x2F;/gi, '/');
}

/**
 * Converts Outlook HTML body into clean, structure-preserving text so
 * daily PROD Support tables, bullet lists, and employee sections remain readable.
 */
export function htmlEmailToReadableText(rawHtmlOrText: string): string {
  if (!rawHtmlOrText) return '';
  let text = rawHtmlOrText
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<\/(tr|div|p|li|h[1-6]|section)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '');

  text = decodeHtmlEntities(text);

  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, ' ').replace(/\|\s*$/g, '').trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1].length > 0))
    .join('\n')
    .trim();
}

async function refreshDelegatedToken(
  refreshToken: string,
  prevMeta: StoredGraphTokenMeta,
): Promise<StoredGraphTokenMeta | null> {
  const clientId = process.env.MICROSOFT_CLIENT_ID;
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET;
  const tenantId = process.env.MICROSOFT_TENANT_ID || 'common';
  if (!clientId || !clientSecret || !refreshToken) return null;

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    scope: EMAIL_AGENT_DELEGATED_SCOPE,
  });

  const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    // Fallback without explicit Mail.Send in case Azure consent has Mail.Read/Mail.ReadWrite only
    const fallbackParams = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      scope: 'openid profile email Mail.Read Mail.ReadWrite offline_access',
    });
    const fallbackRes = await fetch(
      `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: fallbackParams.toString(),
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!fallbackRes.ok) return null;
    const data = await fallbackRes.json();
    const updated: StoredGraphTokenMeta = {
      accountEmail: prevMeta.accountEmail || DEFAULT_OUTLOOK_EMAIL,
      accessToken: data.access_token,
      refreshToken: data.refresh_token || refreshToken,
      scope: String(data.scope || prevMeta.scope || ''),
      expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
      connectedAt: prevMeta.connectedAt || new Date().toISOString(),
    };
    await prisma.integrationConfig.upsert({
      where: { service: EMAIL_AGENT_GRAPH_SERVICE },
      create: {
        service: EMAIL_AGENT_GRAPH_SERVICE,
        connected: true,
        lastSynced: new Date(),
        metadata: JSON.stringify(updated),
      },
      update: {
        connected: true,
        lastSynced: new Date(),
        metadata: JSON.stringify(updated),
      },
    });
    return updated;
  }

  const data = await res.json();
  const updated: StoredGraphTokenMeta = {
    accountEmail: prevMeta.accountEmail || DEFAULT_OUTLOOK_EMAIL,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || refreshToken,
    scope: String(data.scope || prevMeta.scope || ''),
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    connectedAt: prevMeta.connectedAt || new Date().toISOString(),
  };

  await prisma.integrationConfig.upsert({
    where: { service: EMAIL_AGENT_GRAPH_SERVICE },
    create: {
      service: EMAIL_AGENT_GRAPH_SERVICE,
      connected: true,
      lastSynced: new Date(),
      metadata: JSON.stringify(updated),
    },
    update: {
      connected: true,
      lastSynced: new Date(),
      metadata: JSON.stringify(updated),
    },
  });

  return updated;
}

/**
 * Resolves a Graph access token dedicated to the Email Intelligence Agent without
 * modifying or downgrading locked lib/outlook-graph-sync.ts.
 */
export async function resolveEmailAgentGraphAuth(options?: {
  forceRefresh?: boolean;
}): Promise<ResolvedGraphAuth | null> {
  const [agentRow, legacyRow] = await Promise.all([
    prisma.integrationConfig.findUnique({ where: { service: EMAIL_AGENT_GRAPH_SERVICE } }),
    prisma.integrationConfig.findUnique({ where: { service: LEGACY_GRAPH_SERVICE } }),
  ]);

  let agentMeta: StoredGraphTokenMeta = {};
  let legacyMeta: StoredGraphTokenMeta = {};
  try {
    if (agentRow?.metadata) agentMeta = JSON.parse(agentRow.metadata);
  } catch {}
  try {
    if (legacyRow?.metadata) legacyMeta = JSON.parse(legacyRow.metadata);
  } catch {}

  const agentConnectedAt = agentMeta.connectedAt ? new Date(agentMeta.connectedAt).getTime() : 0;
  const legacyConnectedAt = legacyMeta.connectedAt ? new Date(legacyMeta.connectedAt).getTime() : 0;

  // Pick whichever OAuth connection is newer (so re-authorizing Outlook picks up new Mail.Send scopes)
  const primaryMeta =
    legacyConnectedAt > agentConnectedAt || !agentMeta.refreshToken ? legacyMeta : agentMeta;

  if (primaryMeta.refreshToken) {
    const needsRefresh =
      options?.forceRefresh ||
      !agentMeta.accessToken ||
      !agentMeta.expiresAt ||
      legacyConnectedAt > agentConnectedAt ||
      Date.now() >= agentMeta.expiresAt - 5 * 60 * 1000;

    let activeMeta = primaryMeta;
    if (needsRefresh) {
      const refreshed = await refreshDelegatedToken(primaryMeta.refreshToken, primaryMeta);
      if (refreshed?.accessToken) {
        activeMeta = refreshed;
      }
    }

    if (activeMeta.accessToken) {
      const scopes = parseScopes(activeMeta.scope);
      const hasSend = scopes.some((s) => s.toLowerCase() === 'mail.send');
      return {
        accessToken: activeMeta.accessToken,
        accountEmail: activeMeta.accountEmail || DEFAULT_OUTLOOK_EMAIL,
        mode: 'delegated',
        grantedScopes: scopes,
        mailSendGranted: hasSend,
        connectedAt: activeMeta.connectedAt || null,
      };
    }
  }

  // Fallback: App-only Client Credentials (if Entra App has Application Mail permissions)
  const clientId = process.env.MICROSOFT_CLIENT_ID;
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET;
  const tenantId = process.env.MICROSOFT_TENANT_ID;
  if (clientId && clientSecret && tenantId) {
    try {
      const params = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'client_credentials',
        scope: 'https://graph.microsoft.com/.default',
      });
      const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.access_token) {
          return {
            accessToken: data.access_token,
            accountEmail: legacyMeta.accountEmail || DEFAULT_OUTLOOK_EMAIL,
            mode: 'app_only',
            grantedScopes: ['https://graph.microsoft.com/.default'],
            mailSendGranted: false,
            connectedAt: null,
          };
        }
      }
    } catch {}
  }

  return null;
}

async function graphFetchJson<T = any>(
  auth: ResolvedGraphAuth,
  pathOrAbsoluteUrl: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; data?: T; errorText?: string; requestId?: string | null }> {
  const url = pathOrAbsoluteUrl.startsWith('http')
    ? pathOrAbsoluteUrl
    : `https://graph.microsoft.com/v1.0${pathOrAbsoluteUrl}`;

  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${auth.accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    signal: AbortSignal.timeout(15000),
  });

  const requestId = res.headers.get('request-id') || res.headers.get('client-request-id');

  if (res.status === 202 || res.status === 204) {
    return { ok: true, status: res.status, requestId };
  }

  const rawText = await res.text().catch(() => '');
  let parsed: any = undefined;
  try {
    parsed = rawText ? JSON.parse(rawText) : undefined;
  } catch {}

  if (!res.ok) {
    const errMsg =
      parsed?.error?.message || parsed?.error_description || rawText.slice(0, 300) || `HTTP ${res.status}`;
    return {
      ok: false,
      status: res.status,
      data: parsed,
      errorText: errMsg,
      requestId,
    };
  }

  return { ok: true, status: res.status, data: parsed, requestId };
}

function getMailboxBasePath(auth: ResolvedGraphAuth): string {
  return auth.mode === 'app_only'
    ? `/users/${encodeURIComponent(auth.accountEmail)}`
    : '/me';
}

export async function checkOutlookMailConnection(): Promise<EmailConnectionStatus> {
  const auth = await resolveEmailAgentGraphAuth();
  if (!auth) {
    return {
      connected: false,
      accountEmail: DEFAULT_OUTLOOK_EMAIL,
      mode: 'disconnected',
      mailReadGranted: false,
      mailSendGranted: false,
      grantedScopes: [],
      lastConnectedAt: null,
      error: 'Microsoft 365 Outlook is not connected yet. Authorize Outlook to load folders and scan mail.',
    };
  }

  const basePath = getMailboxBasePath(auth);
  const probe = await graphFetchJson<{ value?: any[] }>(
    auth,
    `${basePath}/mailFolders?$top=5&$select=id,displayName`,
  );

  if (!probe.ok) {
    return {
      connected: false,
      accountEmail: auth.accountEmail,
      mode: auth.mode,
      mailReadGranted: false,
      mailSendGranted: auth.mailSendGranted,
      grantedScopes: auth.grantedScopes,
      lastConnectedAt: auth.connectedAt,
      error: `Microsoft Graph mailbox check failed (${probe.status}): ${probe.errorText || 'Unauthorized'}`,
    };
  }

  return {
    connected: true,
    accountEmail: auth.accountEmail,
    mode: auth.mode,
    mailReadGranted: true,
    mailSendGranted: auth.mailSendGranted,
    grantedScopes: auth.grantedScopes,
    lastConnectedAt: auth.connectedAt,
    error: auth.mailSendGranted
      ? null
      : 'Connected for Mail.Read, but Mail.Send delegated permission has not been consented yet. Re-authorize Outlook once in Configuration before sending approved drafts.',
  };
}

export async function listOutlookMailFolders(): Promise<{
  folders: OutlookFolderNode[];
  auth: ResolvedGraphAuth;
}> {
  const auth = await resolveEmailAgentGraphAuth();
  if (!auth) {
    throw new Error('Outlook Microsoft Graph connection is unavailable.');
  }

  const basePath = getMailboxBasePath(auth);
  const results: OutlookFolderNode[] = [];

  async function walkFolders(url: string, parentPath: string, depth: number) {
    let nextUrl: string | null = url;
    let pages = 0;
    while (nextUrl && pages < 5) {
      pages++;
      const res = await graphFetchJson<{
        value?: any[];
        '@odata.nextLink'?: string;
      }>(auth!, nextUrl);

      if (!res.ok) {
        throw new Error(`Failed to fetch Outlook mail folders (${res.status}): ${res.errorText}`);
      }

      const items = res.data?.value || [];
      for (const f of items) {
        const displayName = String(f.displayName || 'Unnamed Folder');
        const fullPath = parentPath ? `${parentPath} / ${displayName}` : displayName;
        results.push({
          id: String(f.id),
          displayName,
          path: fullPath,
          totalItemCount: Number(f.totalItemCount || 0),
          unreadItemCount: Number(f.unreadItemCount || 0),
          childFolderCount: Number(f.childFolderCount || 0),
          wellKnownName: f.wellKnownName || null,
        });

        if (Number(f.childFolderCount || 0) > 0 && depth < 2) {
          await walkFolders(
            `${basePath}/mailFolders/${encodeURIComponent(f.id)}/childFolders?$top=50&$select=id,displayName,totalItemCount,unreadItemCount,childFolderCount`,
            fullPath,
            depth + 1,
          );
        }
      }

      nextUrl = res.data?.['@odata.nextLink'] || null;
    }
  }

  await walkFolders(
    `${basePath}/mailFolders?$top=100&$select=id,displayName,totalItemCount,unreadItemCount,childFolderCount`,
    '',
    0,
  );

  // Also ensure Sent Items folder ID is resolvable explicitly
  try {
    const sentRes = await graphFetchJson<any>(
      auth,
      `${basePath}/mailFolders/sentitems?$select=id,displayName,totalItemCount,unreadItemCount,childFolderCount`,
    );
    if (sentRes.ok && sentRes.data?.id) {
      const existing = results.find((r) => r.id === sentRes.data.id);
      if (existing) {
        existing.wellKnownName = 'sentitems';
      } else {
        results.push({
          id: String(sentRes.data.id),
          displayName: String(sentRes.data.displayName || 'Sent Items'),
          path: String(sentRes.data.displayName || 'Sent Items'),
          totalItemCount: Number(sentRes.data.totalItemCount || 0),
          unreadItemCount: Number(sentRes.data.unreadItemCount || 0),
          childFolderCount: Number(sentRes.data.childFolderCount || 0),
          wellKnownName: 'sentitems',
        });
      }
    }
  } catch {}

  return { folders: results, auth };
}

export interface FetchedGraphEmail {
  graphMessageId: string;
  internetMessageId: string | null;
  conversationId: string | null;
  folderId: string;
  folderName: string;
  isSentItem: boolean;
  subject: string;
  senderName: string;
  senderEmail: string;
  recipients: Array<{ type: 'to' | 'cc'; name: string; address: string }>;
  receivedAt: string;
  bodyText: string;
  bodyPreview: string;
  hasAttachments: boolean;
  attachmentsSummary: Array<{ name: string; contentType: string; size: number; excerpt?: string }>;
}

export async function fetchFolderMessages(params: {
  auth: ResolvedGraphAuth;
  folderId: string;
  folderName: string;
  isSentItem?: boolean;
  sinceIso?: string | null;
  maxMessages?: number;
}): Promise<FetchedGraphEmail[]> {
  const { auth, folderId, folderName, isSentItem = false, sinceIso, maxMessages = 60 } = params;
  const basePath = getMailboxBasePath(auth);
  const dateField = isSentItem ? 'sentDateTime' : 'receivedDateTime';

  const selectFields = [
    'id',
    'internetMessageId',
    'conversationId',
    'subject',
    'from',
    'toRecipients',
    'ccRecipients',
    'receivedDateTime',
    'sentDateTime',
    'bodyPreview',
    'body',
    'hasAttachments',
  ].join(',');

  const queryParts = [
    `$select=${selectFields}`,
    `$orderby=${dateField} desc`,
    `$top=${Math.min(50, maxMessages)}`,
  ];

  if (sinceIso) {
    queryParts.push(`$filter=${dateField} ge ${sinceIso}`);
  }

  let nextUrl: string | null = `${basePath}/mailFolders/${encodeURIComponent(folderId)}/messages?${queryParts.join('&')}`;
  const messages: FetchedGraphEmail[] = [];

  while (nextUrl && messages.length < maxMessages) {
    const res = await graphFetchJson<{ value?: any[]; '@odata.nextLink'?: string }>(auth, nextUrl);
    if (!res.ok) {
      throw new Error(
        `Failed fetching folder "${folderName}" (${res.status}): ${res.errorText || 'Graph error'}`,
      );
    }

    const batch = res.data?.value || [];
    for (const m of batch) {
      if (messages.length >= maxMessages) break;

      const recipients: Array<{ type: 'to' | 'cc'; name: string; address: string }> = [];
      for (const r of m.toRecipients || []) {
        if (r?.emailAddress?.address) {
          recipients.push({
            type: 'to',
            name: String(r.emailAddress.name || ''),
            address: String(r.emailAddress.address).toLowerCase(),
          });
        }
      }
      for (const r of m.ccRecipients || []) {
        if (r?.emailAddress?.address) {
          recipients.push({
            type: 'cc',
            name: String(r.emailAddress.name || ''),
            address: String(r.emailAddress.address).toLowerCase(),
          });
        }
      }

      const rawBody =
        m.body?.contentType?.toLowerCase() === 'html'
          ? htmlEmailToReadableText(String(m.body?.content || ''))
          : String(m.body?.content || m.bodyPreview || '').trim();

      const attachmentsSummary: Array<{
        name: string;
        contentType: string;
        size: number;
        excerpt?: string;
      }> = [];

      if (m.hasAttachments) {
        try {
          const attRes = await graphFetchJson<{ value?: any[] }>(
            auth,
            `${basePath}/messages/${encodeURIComponent(m.id)}/attachments?$top=10&$select=id,name,contentType,size`,
          );
          if (attRes.ok && Array.isArray(attRes.data?.value)) {
            for (const att of attRes.data.value) {
              const ctype = String(att.contentType || '');
              const size = Number(att.size || 0);
              const entry: { name: string; contentType: string; size: number; excerpt?: string } = {
                name: String(att.name || 'attachment'),
                contentType: ctype,
                size,
              };
              if (
                (ctype.startsWith('text/') || /\.(txt|csv|md|json)$/i.test(entry.name)) &&
                size > 0 &&
                size <= 48_000
              ) {
                const fullAtt = await graphFetchJson<any>(
                  auth,
                  `${basePath}/messages/${encodeURIComponent(m.id)}/attachments/${encodeURIComponent(att.id)}`,
                );
                if (fullAtt.ok && fullAtt.data?.contentBytes) {
                  entry.excerpt = Buffer.from(String(fullAtt.data.contentBytes), 'base64')
                    .toString('utf8')
                    .slice(0, 3000);
                }
              }
              attachmentsSummary.push(entry);
            }
          }
        } catch {}
      }

      messages.push({
        graphMessageId: String(m.id),
        internetMessageId: m.internetMessageId ? String(m.internetMessageId) : null,
        conversationId: m.conversationId ? String(m.conversationId) : null,
        folderId,
        folderName,
        isSentItem,
        subject: String(m.subject || '(No Subject)'),
        senderName: String(m.from?.emailAddress?.name || ''),
        senderEmail: String(m.from?.emailAddress?.address || '').toLowerCase(),
        recipients,
        receivedAt: String(m.receivedDateTime || m.sentDateTime || new Date().toISOString()),
        bodyText: rawBody || String(m.bodyPreview || ''),
        bodyPreview: String(m.bodyPreview || '').slice(0, 400),
        hasAttachments: Boolean(m.hasAttachments),
        attachmentsSummary,
      });
    }

    nextUrl = res.data?.['@odata.nextLink'] || null;
  }

  return messages;
}

export async function sendOutlookEmail(params: {
  to: string[];
  cc?: string[];
  subject: string;
  bodyText: string;
}): Promise<{
  success: boolean;
  graphMessageId?: string | null;
  requestId?: string | null;
  sentAt?: string;
  error?: string;
  requiresReconsent?: boolean;
}> {
  const auth = await resolveEmailAgentGraphAuth({ forceRefresh: true });
  if (!auth) {
    return {
      success: false,
      error: 'Microsoft 365 Outlook connection is not configured or expired. Re-connect Outlook first.',
      requiresReconsent: true,
    };
  }

  if (auth.mode === 'delegated' && !auth.mailSendGranted) {
    return {
      success: false,
      error:
        'Missing Microsoft Graph Mail.Send delegated permission. Open AI Agent -> Email Intelligence -> Configuration and click "Re-authorize Outlook with Mail.Send".',
      requiresReconsent: true,
    };
  }

  const recipients = params.to
    .map((e) => e.trim())
    .filter((e) => e.includes('@'))
    .map((address) => ({ emailAddress: { address } }));

  if (recipients.length === 0) {
    return { success: false, error: 'At least one valid recipient email address is required.' };
  }

  const ccRecipients = (params.cc || [])
    .map((e) => e.trim())
    .filter((e) => e.includes('@'))
    .map((address) => ({ emailAddress: { address } }));

  const htmlBody = params.bodyText
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r?\n/g, '<br/>');

  const basePath = getMailboxBasePath(auth);
  const sendRes = await graphFetchJson(auth, `${basePath}/sendMail`, {
    method: 'POST',
    body: JSON.stringify({
      message: {
        subject: params.subject,
        body: {
          contentType: 'HTML',
          content: `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0F172A;line-height:1.55;">${htmlBody}</div>`,
        },
        toRecipients: recipients,
        ...(ccRecipients.length > 0 ? { ccRecipients } : {}),
      },
      saveToSentItems: true,
    }),
  });

  if (!sendRes.ok) {
    const requiresReconsent =
      sendRes.status === 401 ||
      sendRes.status === 403 ||
      /accessdenied|permission|mail\.send|consent/i.test(sendRes.errorText || '');

    return {
      success: false,
      requestId: sendRes.requestId || null,
      error: requiresReconsent
        ? `Outlook rejected Mail.Send (${sendRes.status}): ${sendRes.errorText}. Please authorize Mail.Send permission in Configuration.`
        : `Microsoft Graph sendMail failed (${sendRes.status}): ${sendRes.errorText}`,
      requiresReconsent,
    };
  }

  // Try to locate the persisted Sent Items message ID for exact traceability
  let graphMessageId: string | null = sendRes.requestId || null;
  try {
    await new Promise((r) => setTimeout(r, 900));
    const escapedSubject = params.subject.replace(/'/g, "''");
    const sentLookup = await graphFetchJson<{ value?: any[] }>(
      auth,
      `${basePath}/mailFolders/sentitems/messages?$top=3&$orderby=sentDateTime desc&$filter=subject eq '${escapedSubject}'&$select=id,internetMessageId,sentDateTime`,
    );
    if (sentLookup.ok && sentLookup.data?.value?.[0]?.id) {
      graphMessageId = String(sentLookup.data.value[0].id);
    }
  } catch {}

  return {
    success: true,
    graphMessageId,
    requestId: sendRes.requestId || null,
    sentAt: new Date().toISOString(),
  };
}
