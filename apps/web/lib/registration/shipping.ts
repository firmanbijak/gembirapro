import type { PoolClient } from "pg";
import { assertAddressHierarchy, formatAddress, saveMemberAddress, validateAddressDetails, type AddressDetails } from '../addresses/service.ts';

export type ShippingRecipient = Readonly<{ name: string; phone: string; address: string; addressDetails?:AddressDetails }>;

export class ShippingValidationError extends Error {
  constructor() { super("Invalid shipping recipient"); }
}

export function validateShippingRecipient(value: unknown): ShippingRecipient {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ShippingValidationError();
  const fields = value as Record<string, unknown>;
  if (!["address,name,phone","address,addressDetails,name,phone"].includes(Object.keys(fields).sort().join(","))) throw new ShippingValidationError();
  for (const key of ["name", "phone", "address"]) {
    if (typeof fields[key] !== "string" || !fields[key].trim() || fields[key].includes("\0")) {
      throw new ShippingValidationError();
    }
  }
  // Preserve the full address and line breaks; only trim surrounding whitespace.
  // No inferred owner/sponsor profile, country code, postal fields, or defaults.
  const details=fields.addressDetails===undefined?undefined:validateAddressDetails(fields.addressDetails);
  return Object.freeze({ name: (fields.name as string).trim(), phone: (fields.phone as string).trim(),
    address: details?formatAddress(details):(fields.address as string).trim(),...(details?{addressDetails:details}:{}) });
}

export async function ensureRegistrationShipment(
  client: PoolClient,
  input: { orderId: string; voucherId: string; recipient: ShippingRecipient; authorizedOwnerMemberId: string },
): Promise<void> {
  const recipient = validateShippingRecipient(input.recipient);
  if(recipient.addressDetails){
    await assertAddressHierarchy(client,recipient.addressDetails);
    await client.query('SELECT * FROM ensure_registration_shipment($1,$2,$3,$4,$5,$6,$7::jsonb)',[
      input.orderId,input.voucherId,recipient.name,recipient.phone,recipient.address,`registration:${input.orderId}`,JSON.stringify(recipient.addressDetails)]);
    const row=(await client.query<{member_id:string}>('SELECT member_id FROM orders WHERE id=$1',[input.orderId])).rows[0];
    await saveMemberAddress(client,row.member_id,{name:recipient.name,phone:recipient.phone,details:recipient.addressDetails},true);
    return;
  }
  // Use the caller's transaction/client. Package and recipient member IDs are
  // derived by the existing SQL function from the already-created sales order.
  await client.query("SELECT * FROM ensure_registration_shipment($1,$2,$3,$4,$5,$6)", [
    input.orderId, input.voucherId, recipient.name, recipient.phone, recipient.address,
    `member:${input.authorizedOwnerMemberId}`,
  ]);
}
