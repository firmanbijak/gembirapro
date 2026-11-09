import { getReferralCaptureRuntime } from '@/lib/crm/environment';
import { handleReferralCapture } from '@/lib/crm/http';
export const runtime = 'nodejs';
export const GET = (request: Request) => handleReferralCapture(request, getReferralCaptureRuntime);
export const POST = (request: Request) => handleReferralCapture(request, getReferralCaptureRuntime);
