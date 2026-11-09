import { registrationManagement } from "@/lib/registration/management-http";
export const runtime='nodejs';
export const GET=(request:Request)=>registrationManagement(request,'configuration');
export const POST=(request:Request)=>registrationManagement(request,'configuration');
