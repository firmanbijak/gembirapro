// Persisted legacy keys keep their history; REGISTERED still requires verified registration.
export const stages = ['PROSPECT', 'CONTACTED', 'PRESENTING', 'FOLLOW_UP', 'INTERESTED', 'REGISTERED'] as const;
export type LeadStage = typeof stages[number];
export const stageLabels: Record<LeadStage, string> = {
  PROSPECT: 'Prospecting', CONTACTED: 'Inviting', PRESENTING: 'Presenting', FOLLOW_UP: 'Follow-Up', INTERESTED: 'Closing', REGISTERED: 'Duplication',
};
export const templateKinds = ['SHARING', 'EDUCATION', 'NURTURING'] as const;
export type TemplateKind = typeof templateKinds[number];
export function referralLink(code: string) { return `https://hepipro.com/${code.toLowerCase()}`; }
export function renderTemplate(body: string, code: string, prospect = '', sponsor = code) {
  const values: Record<string, string> = { referral: referralLink(code), nama_prospek: prospect, nama_sponsor: sponsor };
  return body.replace(/\{(referral|nama_prospek|nama_sponsor)\}/g, (_, key: string) => values[key]);
}
export const contactResponses = ['CONTACTED', 'PRESENTING', 'FOLLOW_UP', 'INTERESTED', 'REJECTED', 'OPT_OUT'] as const;
export type ContactResponse = typeof contactResponses[number];
export const journeyLabels: Record<LeadStage, string> = { PROSPECT: 'Cari & Undang Prospek', CONTACTED: 'Cari & Undang Prospek', PRESENTING: 'Follow-Up Hari Ini', FOLLOW_UP: 'Follow-Up Hari Ini', INTERESTED: 'Closing & Mulai Bisnis', REGISTERED: 'Closing & Mulai Bisnis' };
export const memberJourneys = [
  { id: 'invite', title: 'Cari & Undang Prospek', stages: ['PROSPECT', 'CONTACTED'] },
  { id: 'today', title: 'Follow-Up Hari Ini', stages: ['PRESENTING', 'FOLLOW_UP'] },
  { id: 'closing', title: 'Closing & Mulai Bisnis', stages: ['INTERESTED', 'REGISTERED'] },
] as const;
export type MemberJourney = typeof memberJourneys[number]['id'];
export const supportKinds = ['GENERAL', 'TRAINING', 'EVENT'] as const;
export type SupportKind = typeof supportKinds[number];
export type DailyStep = { title: string; body: string; gapDays: number; imageUrl: string | null; videoUrl: string | null; linkUrl: string | null; supportKind?: SupportKind };
export const automationKinds = ['FOLLOW_UP', 'EDUCATION', 'SHARING'] as const;
export type AutomationKind = typeof automationKinds[number];
export type WorkflowStepInput = { kind: AutomationKind; title: string; delayMinutes: number; templateId: string | null };
