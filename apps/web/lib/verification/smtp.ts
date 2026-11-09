import net from "node:net";
import tls from "node:tls";
import { randomUUID } from "node:crypto";
import { normalizeContact, VerificationError, type OtpAdapter } from "./service.ts";

export type SmtpConfig = {
  host: string; port: number; mode: "tls" | "starttls"; username: string; password: string;
  from: string; timeoutMs: number; ca?: string;
};

// A bounded, one-message SMTP session: authenticated TLS only, no plaintext fallback,
// no relay/delivery responses in errors, no protocol or credential logging.
class Replies {
  socket: net.Socket;
  buffer = "";
  lines: string[] = [];
  ready: { code: number; lines: string[] }[] = [];
  failure: Error | undefined;
  waiting: { resolve: (value: { code: number; lines: string[] }) => void; reject: (error: Error) => void } | undefined;
  constructor(socket: net.Socket) {
    this.socket = socket;
    socket.on("data", this.data);
    socket.on("error", this.fail);
    socket.on("close", this.closed);
  }
  fail = () => {
    this.failure = new VerificationError("UNAVAILABLE");
    this.waiting?.reject(this.failure); this.waiting = undefined;
  };
  closed = () => this.fail();
  data = (chunk: Buffer) => {
    this.buffer += chunk.toString("utf8");
    if (this.buffer.length > 16_384) { this.fail(); this.socket.destroy(); return; }
    let index: number;
    while ((index = this.buffer.indexOf("\r\n")) !== -1) {
      const line = this.buffer.slice(0, index); this.buffer = this.buffer.slice(index + 2);
      if (!/^[0-9]{3}[ -]/.test(line) || this.lines.length > 50
          || (this.lines.length && this.lines[0].slice(0, 3) !== line.slice(0, 3))) {
        this.fail(); this.socket.destroy(); return;
      }
      this.lines.push(line);
      if (line[3] === " ") {
        const result = { code: Number(line.slice(0, 3)), lines: this.lines }; this.lines = [];
        if (this.waiting) { this.waiting.resolve(result); this.waiting = undefined; }
        else if (this.ready.length < 5) this.ready.push(result);
        else { this.fail(); this.socket.destroy(); return; }
      }
    }
  };
  read() {
    if (this.failure) return Promise.reject(this.failure);
    const value = this.ready.shift();
    if (value) return Promise.resolve(value);
    return new Promise<{ code: number; lines: string[] }>((resolve, reject) => { this.waiting = { resolve, reject }; });
  }
  detach() {
    this.socket.off("data", this.data); this.socket.off("error", this.fail); this.socket.off("close", this.closed);
    if (this.buffer || this.lines.length || this.ready.length) throw new VerificationError("UNAVAILABLE");
  }
}

export type SmtpMessage = { destination: string; subject: string; text: string; action?: {label:string;url:string}; messageId?: string; signal: AbortSignal; beforeData?: () => Promise<void> };
export class SmtpDeliveryError extends VerificationError {
  readonly outcome: 'NOT_ACCEPTED' | 'UNKNOWN';
  constructor(outcome: 'NOT_ACCEPTED' | 'UNKNOWN') { super('UNAVAILABLE'); this.outcome = outcome; }
}
function encodedSubject(subject: string) {
  if (/^[\x20-\x7e]+$/.test(subject)) return subject;
  const words: string[] = []; let chunk = '';
  for (const char of subject) {
    if (Buffer.byteLength(chunk + char) > 42) { words.push(`=?UTF-8?B?${Buffer.from(chunk).toString('base64')}?=`); chunk = ''; }
    chunk += char;
  }
  if (chunk) words.push(`=?UTF-8?B?${Buffer.from(chunk).toString('base64')}?=`);
  return words.join('\r\n ');
}
export function createSmtpMessageAdapter(config: SmtpConfig) {
  if (!config.host || /[\s\0]/.test(config.host) || !Number.isInteger(config.port) || config.port < 1 || config.port > 65535
      || !["tls", "starttls"].includes(config.mode) || !config.username || !config.password
      || /[\r\n\0]/.test(config.username + config.password) || config.timeoutMs < 1 || config.timeoutMs > 30_000) {
    throw new VerificationError("UNAVAILABLE");
  }
  const from = normalizeContact("email", config.from);
  const settings = Object.freeze({ ...config });
  return { async send(input: SmtpMessage) {
    const to = normalizeContact("email", input.destination);
    if (!input.subject.trim() || Buffer.byteLength(input.subject) > 200 || /[\x00-\x1f\x7f]/.test(input.subject)
        || !input.text || Buffer.byteLength(input.text) > 32768 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(input.text)
        || (input.messageId !== undefined && !/^[A-Za-z0-9._-]{1,100}$/.test(input.messageId))) throw new VerificationError("INVALID_INPUT");
    if(input.action){
      let url:URL;try{url=new URL(input.action.url);}catch{throw new VerificationError('INVALID_INPUT');}
      if(url.protocol!=='https:'||url.username||url.password||input.action.label.length>100||!input.action.label.trim())throw new VerificationError('INVALID_INPUT');
    }
    let socket: net.Socket | undefined; let replies: Replies; let dataStarted = false, rejected = false;
    const abort = () => socket?.destroy(new VerificationError("UNAVAILABLE"));
    const timer = setTimeout(abort, settings.timeoutMs);
    input.signal.addEventListener("abort", abort, { once: true });
    const tlsOptions = { servername: settings.host, rejectUnauthorized: true, minVersion: "TLSv1.2" as const,
      ...(settings.ca ? { ca: settings.ca } : {}) };
    try {
      if (input.signal.aborted) throw new VerificationError("UNAVAILABLE");
      socket = settings.mode === "tls" ? tls.connect({ host: settings.host, port: settings.port, ...tlsOptions })
        : net.connect({ host: settings.host, port: settings.port });
      replies = new Replies(socket);
      async function expect(code: number) {
        const result = await replies.read();
        if (result.code !== code) throw new VerificationError("UNAVAILABLE");
        return result;
      }
      async function command(value: string, code: number) { socket!.write(`${value}\r\n`); return expect(code); }
      await expect(220);
      let hello = await command("EHLO hepipro.local", 250);
      if (settings.mode === "starttls") {
        if (!hello.lines.some((line) => /^250[ -]STARTTLS(?:\s|$)/i.test(line))) throw new VerificationError("UNAVAILABLE");
        await command("STARTTLS", 220);
        replies.detach();
        const secure = tls.connect({ socket, ...tlsOptions });
        socket = secure; replies = new Replies(socket);
        await new Promise<void>((resolve, reject) => {
          secure.once("secureConnect", resolve); secure.once("error", reject);
        });
        hello = await command("EHLO hepipro.local", 250);
      }
      if (!hello.lines.some((line) => /^250[ -]AUTH(?:=|\s).*\bPLAIN\b/i.test(line))) throw new VerificationError("UNAVAILABLE");
      const auth = Buffer.from(`\0${settings.username}\0${settings.password}`).toString("base64");
      await command(`AUTH PLAIN ${auth}`, 235);
      await command(`MAIL FROM:<${from}>`, 250);
      await command(`RCPT TO:<${to}>`, 250);
      await command("DATA", 354);
      const unicode = /[^\x00-\x7f]/.test(input.text) || input.text.split(/\r\n|\r|\n/).some(line => Buffer.byteLength(line) > 900);
      const text = unicode ? Buffer.from(input.text).toString('base64').match(/.{1,76}/g)!.join('\r\n')
        : input.text.replace(/\r\n|\r|\n/g, "\n").replace(/^\./gm, "..").replace(/\n/g, "\r\n");
      let content=["Content-Type: text/plain; charset=UTF-8", `Content-Transfer-Encoding: ${unicode ? 'base64' : '7bit'}`, "",text,""];
      if(input.action){
        const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
        const boundary='hepipro-'+randomUUID(),encode=(value:string)=>Buffer.from(value).toString('base64').match(/.{1,76}/g)!.join('\r\n');
        const html='<html><body style="font-family:Arial,sans-serif;color:#0b234a;font-size:16px;line-height:1.6"><div style="max-width:560px;margin:auto;padding:24px">'+
          '<h1 style="color:#0d6efd">HepiPro</h1><p style="white-space:pre-wrap">'+escape(input.text)+'</p><a style="display:inline-block;padding:14px 24px;border-radius:12px;background:#0d6efd;color:#fff;text-decoration:none;font-weight:bold" href="'+escape(input.action.url)+'">'+escape(input.action.label)+'</a></div></body></html>';
        content=[`Content-Type: multipart/alternative; boundary="${boundary}"`,'',
          '--'+boundary,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',encode(input.text),
          '--'+boundary,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',encode(html),'--'+boundary+'--',''];
      }
      const message = [`From: <${from}>`, `To: <${to}>`, `Subject: ${encodedSubject(input.subject)}`,
        `Date: ${new Date().toUTCString()}`, `Message-ID: <${input.messageId ?? randomUUID()}@${from.split("@")[1]}>`,
        "MIME-Version: 1.0",...content].join("\r\n");
      await input.beforeData?.();
      if (input.signal.aborted) throw new VerificationError('UNAVAILABLE');
      dataStarted = true; socket.write(`${message}\r\n.\r\n`);
      // SMTP acceptance is sufficient for 'sent', never proof of contact ownership.
      const result = await replies.read();
      if (result.code !== 250) { rejected = result.code >= 400 && result.code <= 599; throw new VerificationError('UNAVAILABLE'); }
    } catch { throw new SmtpDeliveryError(!dataStarted || rejected ? 'NOT_ACCEPTED' : 'UNKNOWN'); }
    finally { clearTimeout(timer); input.signal.removeEventListener("abort", abort); socket?.destroy(); }
  } };
}

// OTP keeps its existing contract and transport/security behavior.
export function createSmtpEmailAdapter(config: SmtpConfig): OtpAdapter {
  const transport = createSmtpMessageAdapter(config);
  return { async send(input) {
    if (!/^[0-9]{6,10}$/.test(input.code)) throw new VerificationError("INVALID_INPUT");
    return transport.send({ destination: input.destination, subject: "Kode verifikasi HepiPro",
      text: `Kode verifikasi HepiPro Anda: ${input.code}\nJangan bagikan kode ini kepada siapa pun.`, signal: input.signal });
  } };
}
