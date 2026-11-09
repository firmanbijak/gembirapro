import { randomUUID } from "node:crypto";
import type { Pool,PoolClient } from "pg";
import { verificationTransaction,normalizeContact } from "../verification/service.ts";
import { seal,unseal,ManualPaymentError } from "./private-data.ts";

export type NoticeEvent='ORDER_CREATED'|'PAYMENT_SUBMITTED'|'PAYMENT_APPROVED'|'PAYMENT_REJECTED'|'VOUCHERS_ISSUED';
export type NoticeMessage={destination:string;subject:string;text:string;messageId:string;signal:AbortSignal};
export type NoticeAdapter={send(message:NoticeMessage):Promise<void>};
export const unavailableNoticeAdapter:NoticeAdapter={async send(){throw new ManualPaymentError('UNAVAILABLE');}};
const descriptions:Record<NoticeEvent,string>={ORDER_CREATED:'Order PIN dibuat. Silakan lihat rekening dan nominal di halaman order.',
  PAYMENT_SUBMITTED:'Konfirmasi transfer diterima dan menunggu verifikasi Superadmin.',PAYMENT_APPROVED:'Pembayaran PIN telah disetujui setelah pencocokan mutasi rekening.',
  PAYMENT_REJECTED:'Pembayaran PIN ditolak. Silakan lihat keputusan pada halaman order.',VOUCHERS_ISSUED:'PIN telah diterbitkan. Silakan periksa wallet Anda.'};
export function renderNotice(event:NoticeEvent,orderId:string,amountIdr:string){
  return {subject:`HepiPro - Order PIN #${orderId}`,text:`Order PIN #${orderId}\nNominal: Rp${amountIdr}\n${descriptions[event]}\nNotifikasi ini tidak memuat kode PIN atau bukti transfer.`};
}
export function createTransactionNotifier(options:{pool:Pool;secret:string;email?:NoticeAdapter;whatsapp?:NoticeAdapter}){
  const {pool,secret}=options;
  if(Buffer.byteLength(secret)<32)throw new ManualPaymentError('UNAVAILABLE');
  const adapters={EMAIL:options.email??unavailableNoticeAdapter,WHATSAPP:options.whatsapp??unavailableNoticeAdapter};
  return {
    async enqueue(db:PoolClient,orderId:string,memberId:string,event:NoticeEvent){
      const email=(await db.query<{email:string}>('SELECT email FROM login_credentials WHERE member_id=$1',[memberId])).rows[0]?.email;
      if(!email)throw new ManualPaymentError('UNAVAILABLE');
      const id=randomUUID();const destination=normalizeContact('email',email);
      await db.query(`INSERT INTO transaction_notifications(id,order_id,event,channel,recipient_ciphertext)
        VALUES($1,$2,$3,'EMAIL',$4) ON CONFLICT(order_id,event,channel) DO NOTHING`,
      [id,orderId,event,seal(secret,'notice',id,Buffer.from(destination))]);
    },
    // Explicit internal worker, not a public endpoint or an automatically installed service.
    // SMTP cannot guarantee exactly-once delivery after a crash; stable Message-ID aids deduplication.
    async dispatch(limit=10){
      if(!Number.isInteger(limit)||limit<1||limit>50)throw new ManualPaymentError('INVALID_INPUT');
      let sent=0,retried=0;
      for(let index=0;index<limit;index++){
        const token=randomUUID();
        const row=await verificationTransaction(pool,async(db)=>{
          return (await db.query<{id:string;order_id:string;event:NoticeEvent;channel:'EMAIL'|'WHATSAPP';recipient_ciphertext:Buffer;attempts:number}>(
            `WITH candidate AS (SELECT id FROM transaction_notifications WHERE
              (state='PENDING' AND next_attempt_at<=clock_timestamp()) OR (state='SENDING' AND lease_expires_at<=clock_timestamp())
              ORDER BY next_attempt_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
             UPDATE transaction_notifications n SET state='SENDING',attempts=attempts+1,lease_token=$1,
               lease_expires_at=clock_timestamp()+interval '60 seconds'
             FROM candidate c WHERE n.id=c.id RETURNING n.*`,[token])).rows[0];
        });
        if(!row)break;
        try{
          const amount=(await pool.query<{payable_total_idr:string}>(`SELECT g.payable_total_idr FROM voucher_purchase_details d
            JOIN voucher_purchase_groups g ON g.id=d.group_id WHERE d.order_id=$1`,[row.order_id])).rows[0].payable_total_idr;
          const message={...renderNotice(row.event,row.order_id,amount),destination:unseal(secret,'notice',row.id,row.recipient_ciphertext).toString(),messageId:row.id,signal:AbortSignal.timeout(15_000)};
          await Promise.race([adapters[row.channel].send(message),new Promise<never>((_,reject)=>message.signal.addEventListener('abort',()=>reject(new ManualPaymentError('UNAVAILABLE')),{once:true}))]);
          const done=await pool.query(`UPDATE transaction_notifications SET state='SENT',sent_at=clock_timestamp(),lease_token=NULL,
            lease_expires_at=NULL,last_error_code=NULL WHERE id=$1 AND state='SENDING' AND lease_token=$2`,[row.id,token]);
          sent+=done.rowCount??0;
        }catch{
          await pool.query(`UPDATE transaction_notifications SET state='PENDING',lease_token=NULL,lease_expires_at=NULL,
            last_error_code='DELIVERY_UNAVAILABLE',next_attempt_at=clock_timestamp()+make_interval(secs=>$3)
            WHERE id=$1 AND state='SENDING' AND lease_token=$2`,[row.id,token,Math.min(3600,60*2**Math.min(row.attempts-1,6))]);
          retried++;
        }
      }
      return {sent,retried};
    },
  };
}
