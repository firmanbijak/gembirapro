// Future send adapters must establish recipient consent and provider readiness separately.
// No external CRM adapter is registered or invoked by the internal reminder engine.
export type CrmChannel = 'manual' | 'email' | 'whatsapp';
export type PreparedCrmMessage = { text: string; imageUrl: string | null; videoUrl: string | null; linkUrl: string | null };
export interface CrmChannelAdapter {
  readonly channel: CrmChannel;
  readonly available: boolean;
  prepare(message: PreparedCrmMessage): PreparedCrmMessage;
}
export const manualCrmAdapter: CrmChannelAdapter = { channel: 'manual', available: true, prepare: message => ({ ...message }) };
export function crmChannelAvailable(channel: CrmChannel) { return channel === 'manual'; }
export function manualMessageText(message: PreparedCrmMessage) {
  const prepared = manualCrmAdapter.prepare(message);
  return [prepared.text, prepared.imageUrl, prepared.videoUrl, prepared.linkUrl].filter(Boolean).join('\n');
}
