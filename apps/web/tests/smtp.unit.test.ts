import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import test from "node:test";
import { createSmtpEmailAdapter,createSmtpMessageAdapter,SmtpDeliveryError } from "../lib/verification/smtp.ts";
import { VerificationError } from "../lib/verification/service.ts";

test("SMTP real protocol uses verified TLS, STARTTLS, authentication and bounded failures", { timeout: 20000 }, async (t) => {
  const folder = await mkdtemp(path.join(os.tmpdir(), "hepipro-smtp-test-"));
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost",
      "-addext", "subjectAltName=DNS:localhost", "-keyout", path.join(folder, "key.pem"), "-out", path.join(folder, "cert.pem")], { stdio: "ignore" });
    const key = await readFile(path.join(folder, "key.pem")); const cert = await readFile(path.join(folder, "cert.pem"));
    async function server(mode: "tls" | "starttls" | "no-starttls" | "timeout", rejectAuth = false, final: 'accept' | 'reject' | 'disconnect' = 'accept') {
      const sockets = new Set<net.Socket>(); const commands: string[] = []; const messages: string[] = [];
      function track(socket: net.Socket) { sockets.add(socket); socket.on("error", () => {}); socket.on("close", () => sockets.delete(socket)); }
      function wire(socket: net.Socket, secure: boolean, greet = true) {
        let buffer = ""; let data = false; let message: string[] = [];
        const receive = (chunk: Buffer) => {
          buffer += chunk.toString(); let end: number;
          while ((end = buffer.indexOf("\r\n")) >= 0) {
            const line = buffer.slice(0, end); buffer = buffer.slice(end + 2);
            if (data) {
              if (line === ".") { messages.push(message.join("\n")); data = false; message = []; if(final==='disconnect')socket.destroy();else socket.write(final==='reject'?"550 Not accepted\r\n":"250 Accepted\r\n"); }
              else message.push(line);
              continue;
            }
            commands.push(line);
            if (line.startsWith("EHLO")) socket.write(!secure && mode === "starttls" ? "250-localhost\r\n250 STARTTLS\r\n" : "250-localhost\r\n250 AUTH PLAIN\r\n");
            else if (line === "STARTTLS") {
              socket.removeListener("data", receive);
              socket.write("220 Upgrade\r\n", () => {
                const secured = new tls.TLSSocket(socket, { isServer: true, secureContext: tls.createSecureContext({ key, cert }) });
                track(secured); wire(secured, true, false);
              });
              return;
            } else if (line.startsWith("AUTH PLAIN ")) {
              assert.equal(secure, true, "Credentials must never be sent before TLS");
              socket.write(rejectAuth ? "535 private-provider-diagnostic\r\n" : "235 Authenticated\r\n");
            } else if (line.startsWith("MAIL FROM:") || line.startsWith("RCPT TO:")) socket.write("250 OK\r\n");
            else if (line === "DATA") { data = true; socket.write("354 Send data\r\n"); }
          }
        };
        socket.on("data", receive); if (greet && mode !== "timeout") socket.write("220 localhost test\r\n");
      }
      const listener = mode === "tls" ? tls.createServer({ key, cert }, (socket) => { track(socket); wire(socket, true); })
        : net.createServer((socket) => { track(socket); wire(socket, false); });
      listener.on("tlsClientError", () => {});
      await new Promise<void>((resolve) => listener.listen(0, resolve));
      const port = (listener.address() as net.AddressInfo).port;
      return { commands, messages, port, async close() { for (const socket of sockets) socket.destroy(); await new Promise<void>((resolve) => listener.close(() => resolve())); } };
    }
    const base = { host: "localhost", username: "test-user", password: "test-secret", from: "verify@example.test", timeoutMs: 1500, ca: cert.toString() };
    const input = () => ({ destination: "candidate@example.test", code: "654321", challengeId: "isolated-test", signal: new AbortController().signal });
    for (const mode of ["tls", "starttls"] as const) await t.test(`${mode}: SMTP acceptance contains the OTP without returning it`, async () => {
      const smtp = await server(mode);
      try {
        const adapter = createSmtpEmailAdapter({ ...base, mode, port: smtp.port });
        assert.equal(await adapter.send(input()), undefined);
        assert.equal(smtp.messages.length, 1); assert.ok(smtp.messages[0].includes("654321"));
        assert.ok(smtp.commands.some((command) => command.startsWith("AUTH PLAIN ")));
      } finally { await smtp.close(); }
    });
    await t.test("transaction notice reuses TLS transport, stable Message-ID and safe SMTP DATA escaping",async()=>{
      const smtp=await server('tls');
      try{
        const adapter=createSmtpMessageAdapter({...base,mode:'tls',port:smtp.port});
        await adapter.send({destination:'buyer@example.test',subject:'HepiPro - Order PIN #123',text:'Order PIN #123\n.\nStill one message',messageId:'test-notice-id',signal:new AbortController().signal});
        assert.equal(smtp.messages.length,1);assert.ok(smtp.messages[0].includes('Message-ID: <test-notice-id@example.test>'));
        assert.ok(smtp.messages[0].includes('\n..\n'));assert.ok(smtp.messages[0].includes('Still one message'));
        await assert.rejects(adapter.send({destination:'buyer@example.test',subject:'Subject\r\nBcc: injected',text:'Test',signal:new AbortController().signal}),VerificationError);
      }finally{await smtp.close();}
    });
    await t.test("untrusted TLS certificate is rejected", async () => {
      const smtp = await server("tls");
      try { await assert.rejects(createSmtpEmailAdapter({ ...base, ca: undefined, mode: "tls", port: smtp.port }).send(input()), VerificationError); }
      finally { await smtp.close(); }
    });
    await t.test('Unicode personal messages use MIME encoding; pre-DATA gate prevents delivery', async () => {
      const smtp = await server('tls');
      try {
        const adapter = createSmtpMessageAdapter({ ...base, mode: 'tls', port: smtp.port });
        await adapter.send({ destination: 'member@example.test', subject: 'Aktivitas — HepiPro', text: 'Sapa José → dampingi.', signal: new AbortController().signal });
        assert.ok(smtp.messages[0].includes('Subject: =?UTF-8?B?'));
        assert.ok(smtp.messages[0].includes('Content-Transfer-Encoding: base64'));
        assert.equal(Buffer.from(smtp.messages[0].split('\n\n')[1].trim(), 'base64').toString(), 'Sapa José → dampingi.');
        await assert.rejects(adapter.send({ destination: 'member@example.test', subject: 'Test', text: 'Never sent', signal: new AbortController().signal,
          async beforeData() { throw new Error('Quiet hours began'); } }), (e: unknown) => e instanceof SmtpDeliveryError && e.outcome === 'NOT_ACCEPTED');
        assert.equal(smtp.messages.length, 1);
      } finally { await smtp.close(); }
    });
    await t.test('welcome Email has escaped HTML login button and plain text fallback over verified TLS',async()=>{
      const smtp=await server('tls');
      try{
        const adapter=createSmtpMessageAdapter({...base,mode:'tls',port:smtp.port});
        await adapter.send({destination:'member@example.test',subject:'Kode Login HepiPro',text:'Synthetic <member> & contact',action:{label:'Masuk ke HepiPro',url:'https://hepipro.test/login'},signal:new AbortController().signal});
        assert.ok(smtp.messages[0].includes('multipart/alternative'));
        const encoded=smtp.messages[0].split('Content-Type: text/html; charset=UTF-8')[1].split('\n\n')[1].split('\n--')[0].trim();
        const html=Buffer.from(encoded,'base64').toString();
        assert.ok(html.includes('href="https://hepipro.test/login"'));assert.ok(html.includes('Masuk ke HepiPro'));
        assert.ok(html.includes('Synthetic &lt;member&gt; &amp; contact'));assert.equal(html.includes('Synthetic <member>'),false);
        await assert.rejects(adapter.send({destination:'member@example.test',subject:'Test',text:'No send',action:{label:'Invalid',url:'javascript:alert(1)'},signal:new AbortController().signal}),VerificationError);
      }finally{await smtp.close();}
    });
    await t.test('explicit SMTP rejection is retryable; lost final acknowledgement remains unknown', async () => {
      for (const final of ['reject', 'disconnect'] as const) {
        const smtp = await server('tls', false, final);
        try {
          await assert.rejects(createSmtpMessageAdapter({ ...base, mode: 'tls', port: smtp.port }).send({ destination: 'member@example.test', subject: 'Test', text: 'Test', signal: new AbortController().signal }),
            (e: unknown) => e instanceof SmtpDeliveryError && e.outcome === (final === 'reject' ? 'NOT_ACCEPTED' : 'UNKNOWN'));
          assert.equal(smtp.messages.length, 1);
        } finally { await smtp.close(); }
      }
    });
    await t.test("STARTTLS cannot downgrade to plaintext or leak provider diagnostics", async () => {
      for (const rejectAuth of [false, true]) {
        const smtp = await server(rejectAuth ? "tls" : "no-starttls", rejectAuth);
        try {
          await assert.rejects(createSmtpEmailAdapter({ ...base, mode: rejectAuth ? "tls" : "starttls", port: smtp.port }).send(input()),
            (error: unknown) => error instanceof VerificationError && !error.message.includes("private-provider"));
          if (!rejectAuth) assert.equal(smtp.commands.some((command) => command.startsWith("AUTH")), false);
        } finally { await smtp.close(); }
      }
    });
    await t.test("timeout and header injection fail closed", async () => {
      const smtp = await server("timeout");
      try {
        const adapter = createSmtpEmailAdapter({ ...base, timeoutMs: 30, mode: "starttls", port: smtp.port });
        await assert.rejects(adapter.send(input()), VerificationError);
        await assert.rejects(adapter.send({ ...input(), destination: "x@example.test\r\nBcc: y@example.test" }), VerificationError);
        assert.equal(smtp.messages.length, 0);
      } finally { await smtp.close(); }
    });
  } finally { await rm(folder, { recursive: true, force: true }); }
});
