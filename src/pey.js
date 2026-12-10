// Cliente e integración con API de Pey (CoDi) + Webhooks + Fallback Demo
const crypto = require('crypto');
const QRCode = require('qrcode');
const { Webhook } = require('standardwebhooks');

const PEY_BASE_URL = 'https://api.pey.mx';

class PeyService {
  constructor() {
    this.apiKey = (process.env.PEY_API_KEY || '').trim();
    this.bankAccountId = (process.env.PEY_BANK_ACCOUNT_ID || '').trim();
    this.webhookSecret = (process.env.PEY_WEBHOOK_SECRET || '').trim();
    this.isDemoMode =
      !this.apiKey ||
      String(process.env.DEMO_MODE || '').toLowerCase() === 'true';

    // Almacén en memoria de cobros pendientes/pagados e idempotencia de webhooks
    this.orders = new Map();
    this.processedWebhookIds = new Set();
  }

  getModeInfo() {
    return {
      mode: this.isDemoMode ? 'demo' : 'live',
      hasApiKey: Boolean(this.apiKey),
      hasBankAccountId: Boolean(this.bankAccountId),
      hasWebhookSecret: Boolean(this.webhookSecret)
    };
  }

  /**
   * Crea un QR CoDi en Pey (o un QR de simulación si está en modo Demo).
   */
  async createCodiQr({ amount, concept, metadata }) {
    const cleanConcept = String(concept || 'RokoPay - Cancion').slice(0, 40);
    const numRef = String(Math.floor(100000 + Math.random() * 900000));

    if (this.isDemoMode) {
      const codiQrId = `demo_${crypto.randomBytes(6).toString('hex')}`;
      const qrPayload = JSON.stringify({
        type: 'CODI_DEMO_ROKOPAY',
        id: codiQrId,
        amount,
        concept: cleanConcept,
        numRef
      });
      const qrImage = await QRCode.toDataURL(qrPayload, {
        width: 300,
        margin: 2,
        color: { dark: '#0b0b14', light: '#ffffff' }
      });

      const order = {
        id: codiQrId,
        amount,
        concept: cleanConcept,
        numRef,
        status: 'PENDING',
        metadata,
        qrImage,
        qrString: qrPayload,
        createdAt: Date.now(),
        mode: 'demo'
      };
      this.orders.set(codiQrId, order);
      return order;
    }

    const payloadBody = {
      amount: Number(amount),
      concept: cleanConcept,
      expiration: 3600,
      numRef,
      generateImage: true,
      metadata
    };
    if (this.bankAccountId) {
      payloadBody.bankAccountId = this.bankAccountId;
    }

    const res = await fetch(`${PEY_BASE_URL}/codi/qr`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payloadBody)
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.message || data?.error || `Pey API error (${res.status})`);
    }

    const rawQr = data.qrImage || '';
    const qrImage =
      rawQr && !rawQr.startsWith('data:')
        ? `data:image/png;base64,${rawQr}`
        : rawQr;

    const order = {
      id: data.id,
      amount: Number(amount),
      concept: cleanConcept,
      numRef,
      status: 'PENDING',
      metadata,
      qrImage,
      qrString: data.qrString,
      createdAt: Date.now(),
      mode: 'live'
    };
    this.orders.set(data.id, order);
    return order;
  }

  /**
   * Consulta el estado de un QR CoDi (en vivo vía GET /transaction/codi/qr/:id o en memoria si es Demo).
   */
  async checkQrStatus(codiQrId) {
    const order = this.orders.get(codiQrId);
    if (!order) return null;
    if (order.status === 'PAID' || order.mode === 'demo') {
      return order;
    }

    try {
      const res = await fetch(`${PEY_BASE_URL}/transaction/codi/qr/${encodeURIComponent(codiQrId)}`, {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        }
      });
      if (res.ok) {
        const txData = await res.json();
        const txs = Array.isArray(txData) ? txData : txData?.transactions || [txData];
        const paidTx = txs.find((t) => t && t.status === 'PAID');
        if (paidTx) {
          order.status = 'PAID';
          order.transactionId = paidTx.id || paidTx.transactionId || codiQrId;
          order.paidAt = paidTx.datePaid || new Date().toISOString();
        }
      }
    } catch (err) {
      console.error('Error polling Pey status:', err.message);
    }

    return order;
  }

  markOrderPaid(codiQrId, transactionId) {
    const order = this.orders.get(codiQrId);
    if (!order) return null;
    if (order.status === 'PAID') {
      return { order, alreadyPaid: true };
    }
    order.status = 'PAID';
    order.transactionId = transactionId || `tx_${Date.now()}`;
    order.paidAt = new Date().toISOString();
    return { order, alreadyPaid: false };
  }

  /**
   * Verifica firma Standard Webhooks y controla idempotencia con webhook-id.
   */
  verifyWebhook(rawBody, headers) {
    const webhookId = headers['webhook-id'];
    if (webhookId && this.processedWebhookIds.has(webhookId)) {
      return { duplicate: true, event: null };
    }

    let event;
    if (this.webhookSecret) {
      const wh = new Webhook(this.webhookSecret);
      event = wh.verify(rawBody, headers);
    } else {
      event = JSON.parse(rawBody);
    }

    if (webhookId) {
      this.processedWebhookIds.add(webhookId);
    }
    return { duplicate: false, event };
  }
}

module.exports = { PeyService };
