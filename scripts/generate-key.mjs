#!/usr/bin/env node
import crypto from 'node:crypto';

// Deve ser exatamente igual ao FOUNDER_SECRET_SALT em src/audio/billingService.ts
const FOUNDER_SECRET_SALT = 'SOUNDER-FOUNDER-2026-KEY-SALT';

const rawDeviceId = process.argv[2];

if (!rawDeviceId) {
  console.error('Uso: node scripts/generate-key.mjs SND-XXXX-XXXX');
  process.exit(1);
}

const deviceId = rawDeviceId.trim().toUpperCase();
if (!/^SND-[0-9A-F]{4}-[0-9A-F]{4}$/.test(deviceId)) {
  console.error(`ID inválido: "${rawDeviceId}". Formato esperado: SND-XXXX-XXXX`);
  process.exit(1);
}

const hashHex = crypto
  .createHash('sha256')
  .update(`${FOUNDER_SECRET_SALT}:${deviceId}`, 'utf8')
  .digest('hex')
  .toUpperCase();

const founderKey = `PRO-${hashHex.slice(0, 4)}-${hashHex.slice(4, 8)}`;

console.log(`Dispositivo: ${deviceId}`);
console.log(`Chave Fundador: ${founderKey}`);
