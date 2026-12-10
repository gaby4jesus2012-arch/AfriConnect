import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

export function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashTwoFactorCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim()).digest('hex');
}

export function maskEmail(email: string): string {
  const [name, domain] = email.toLowerCase().trim().split('@');
  if (!name || !domain) return email;
  const visible = name.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(2, name.length - 2))}@${domain}`;
}

export async function sendTwoFactorEmail(email: string, code: string): Promise<void> {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) {
    throw new Error('Email delivery is not configured. Configure SMTP_HOST, SMTP_USER, and SMTP_PASS.');
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || `AfriConnect <${user}>`,
    to: email,
    subject: 'Your AfriConnect verification code',
    text: `Your AfriConnect verification code is ${code}. It expires in 10 minutes.`,
    html: `<div style="font-family:Arial,sans-serif"><p>Your AfriConnect verification code is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>This code expires in 10 minutes.</p></div>`,
  });
}
