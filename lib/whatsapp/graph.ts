// The Meta Graph API version every WhatsApp Cloud API call uses (tracker 2.7,
// audit KUA-16), in one place. v21.0 stops working on 2027-01-21; v25.0 is
// supported until 2028-07-29
// (https://developers.facebook.com/docs/graph-api/changelog/versions).
// The webhook payloads Meta sends do not follow this constant (Meta does not
// document which version they follow); the webhook reads no field that
// changed between v21.0 and v25.0.

export const GRAPH_API_VERSION = 'v25.0';

const GRAPH_ORIGIN = 'https://graph.facebook.com';

/**
 * The Graph API URL of `path`, e.g. graphUrl(`${phoneNumberId}/messages`,
 * creds.graphVersion, creds.appSecretProof). Every send passes its
 * credentials' version (WaCreds, lib/whatsapp/credentials.ts), today always
 * GRAPH_API_VERSION, and their appsecret_proof (owner decision D33), which is
 * appended to the query string; without a proof the URL is unchanged. Only
 * Graph API URLs get it: never a media lookaside URL Meta returns.
 */
export function graphUrl(path: string, version: string = GRAPH_API_VERSION, proof?: string | null): string {
    const url = `${GRAPH_ORIGIN}/${version}/${path.replace(/^\/+/, '')}`;
    if (!proof) return url;
    return `${url}${url.includes('?') ? '&' : '?'}appsecret_proof=${encodeURIComponent(proof)}`;
}
